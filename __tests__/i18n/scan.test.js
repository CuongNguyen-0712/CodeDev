import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { afterAll, describe, expect, it } from "vitest";

/** scripts/i18n-scan.mjs: one `file:line: text` per hard-coded UI string, exit 1 when any. */
const dir = mkdtempSync(join(tmpdir(), "i18n-scan-"));
let n = 0;

const scan = (source, ...args) => {
    const file = join(dir, `case${n++}.jsx`);
    writeFileSync(file, source);
    const run = spawnSync(process.execPath, ["scripts/i18n-scan.mjs", file, ...args], { encoding: "utf8" });
    return { lines: run.stdout.split("\n").filter(Boolean), status: run.status, stderr: run.stderr };
};

afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe("i18n-scan", () => {
    it("reports a JSX text node", () => {
        const { lines, status } = scan(`export const A = () => <p>Hello world</p>;\n`);
        expect(lines).toHaveLength(1);
        expect(lines[0]).toMatch(/case\d+\.jsx:1: Hello world$/);
        expect(status).toBe(1);
    });

    it("ignores translated text", () => {
        const { lines, status } = scan(`export const A = ({ t }) => <p>{t("x")}</p>;\n`);
        expect(lines).toEqual([]);
        expect(status).toBe(0);
    });

    it("skips a line marked i18n-ignore", () => {
        const { lines } = scan(`export const A = () => <div><p>Hello</p> {/* i18n-ignore: brand */}</div>;\n`);
        expect(lines).toEqual([]);
    });

    it("reports a hard-coded placeholder", () => {
        const { lines } = scan(`export const A = () => <input placeholder="Search..." />;\n`);
        expect(lines).toHaveLength(1);
        expect(lines[0]).toMatch(/:1: Search\.\.\.$/);
    });

    it("reports aria-label, title, alt, label and toast strings, on their own lines", () => {
        const { lines } = scan([
            `import { toast } from "sonner";`,
            `export const A = () => (`,
            `  <div aria-label="Main" title="Tip">`,
            `    <img alt="Avatar" />`,
            `    <Field label={"Name"} />`,
            `    <button onClick={() => toast.success("Saved")}>{"x"}</button>`,
            `  </div>`,
            `);`,
        ].join("\n"));
        expect(lines.map((l) => l.replace(/^.*?:(\d+):/, "$1:"))).toEqual(["3: Main", "3: Tip", "4: Avatar", "5: Name", "6: Saved"]);
    });

    it("lets brand, unit and rank names through", () => {
        const { lines } = scan(`export const A = () => <p title="Premium">CodeDev <b>EXP</b> Legend</p>;\n`);
        expect(lines).toEqual([]);
    });

    it("skips text that does not start with a letter, and excluded paths", () => {
        expect(scan(`export const A = ({ n }) => <p>· {n}</p>;\n`).lines).toEqual([]);
        expect(scan(`export const A = () => <p>Hello</p>;\n`, "--exclude", dir).lines).toEqual([]);
    });
});

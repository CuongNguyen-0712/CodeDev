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

// "dir/caseN.jsx:3: Text" -> "3: Text"
const text = (line) => line.replace(/^.*?:(\d+):/, "$1:");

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
            `    <button onClick={() => toast.success("Saved")}>{t("ok")}</button>`,
            `  </div>`,
            `);`,
        ].join("\n"));
        expect(lines.map(text)).toEqual(["3: Main", "3: Tip", "4: Avatar", "5: Name", "6: Saved"]);
    });

    it("lets brand, unit and rank names through", () => {
        const { lines } = scan(`export const A = () => <p title="Premium">CodeDev <b>EXP</b> Legend</p>;\n`);
        expect(lines).toEqual([]);
    });

    it("skips text without a letter, and excluded paths", () => {
        expect(scan(`export const A = ({ n }) => <p>· {n} / 10</p>;\n`).lines).toEqual([]);
        expect(scan(`export const A = () => <p>Hello</p>;\n`, "--exclude", dir).lines).toEqual([]);
    });

    it("reports text that starts with punctuation or a digit when it holds a word", () => {
        const { lines } = scan(`export const A = ({ n }) => <p>{n} (You)</p>;\n`);
        expect(lines.map(text)).toEqual(["1: (You)"]);
    });

    it("reports both branches of a conditional child and the value of a logical child", () => {
        const { lines } = scan([
            `export const A = ({ pending, ok, error }) => (`,
            `  <button>`,
            `    {pending ? "Signing in..." : "Sign in"}`,
            `    {ok && "Saved"}`,
            `    {error || "Unknown error"}`,
            `    {"Plain"}`,
            `    {ok ? <b>Bold</b> : null}`,
            `  </button>`,
            `);`,
        ].join("\n"));
        expect(lines.map(text)).toEqual(["3: Signing in...", "3: Sign in", "4: Saved", "5: Unknown error", "6: Plain", "7: Bold"]);
    });

    it("leaves strings in other attributes and in code alone", () => {
        const { lines } = scan(`export const A = ({ on }) => <p className={on ? "flex" : "hidden"} data-x="Word">{on ? t("a") : t("b")}</p>;\n`);
        expect(lines).toEqual([]);
    });

    it("reports every branch of a watched attribute, and the extra watched attributes", () => {
        const { lines } = scan([
            `export const A = ({ editing }) => <div>`,
            `  <input aria-label={editing ? "Edit message" : "Message"} />`,
            `  <Field errorTitle="Oops" hint="Use 8 characters" message="Saved" placeholderText="Pick one" />`,
            `  <Pick noneLabel="None" confirmLabel="Delete" tooltip="More" />`,
            `</div>;`,
        ].join("\n"));
        expect(lines.map(text)).toEqual([
            "2: Edit message", "2: Message", "3: Oops", "3: Use 8 characters", "3: Saved", "3: Pick one", "4: None", "4: Delete", "4: More",
        ]);
    });

    it("reports title and description in toast options", () => {
        const { lines } = scan(`toast.error("Failed", { description: "Try again later", title: "Oops", id: "save-error" });\n`);
        expect(lines.map(text)).toEqual(["1: Failed", "1: Try again later", "1: Oops"]);
    });

    it("reports UI-text object properties only with --props", () => {
        const source = [
            `const ITEMS = [{ key: "a", label: "Not started", description: done ? "All done" : "Keep going" }];`,
            `const OTHER = { title: "Courses", emptyText: "Nothing here", tooltip: "Tip", hint: "Hint", url: "/course" }; // i18n-ignore`,
            `const MORE = { message: "Saved", placeholder: "Search", errorTitle: "Failed" };`,
        ].join("\n");
        expect(scan(source).lines).toEqual([]);
        expect(scan(source, "--props").lines.map(text)).toEqual(["1: Not started", "1: All done", "1: Keep going", "3: Saved", "3: Search", "3: Failed"]);
    });

    it("does not report a toast option twice with --props", () => {
        const { lines } = scan(`toast.success("Saved", { description: "Your changes are live" });\n`, "--props");
        expect(lines.map(text)).toEqual(["1: Saved", "1: Your changes are live"]);
    });
});

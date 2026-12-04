import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const script = path.resolve("content/tools/build-lesson.mjs");
const dirs = [];

const entry = (url, extra = {}) => ({ key: "k", url, width: 10, height: 20, format: "png", bytes: 1, checksum: "c", ...extra });

const FLOW = `export default { title: "T", keep: ["SQL"],
  nodes: [{ id: "a", kind: "service", label: "API", at: [0, 2] }, { id: "b", kind: "store", label: "DB", at: [2, 2] }],
  links: [{ from: "a", to: "b", kind: "sql", label: "SQL", both: true }],
  steps: [{ caption: "start", add: ["a", "b"], connect: ["a-b"] }, { caption: "write", send: { from: "a", to: "b", kind: "req" } }] };`;
const SRC = (name) => `export default ({ flow }) => ({ _id: "l1", title: "T", content: [flow("${name}", { alt: "A" })] });`;

function lesson({ flows, source, vi, assets }) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lesson-"));
    dirs.push(dir);
    fs.writeFileSync(path.join(dir, "lesson.source.mjs"), source);
    if (vi) fs.writeFileSync(path.join(dir, "lesson.vi.mjs"), vi);
    fs.writeFileSync(path.join(dir, "challenges.json"), JSON.stringify({ challenges: [] }));
    if (assets) fs.writeFileSync(path.join(dir, "assets.json"), JSON.stringify(assets));
    if (flows) {
        fs.mkdirSync(path.join(dir, "flows"));
        for (const [name, body] of Object.entries(flows)) fs.writeFileSync(path.join(dir, "flows", `${name}.mjs`), body);
    }
    return dir;
}
const build = (dir, ...flags) => execFileSync(process.execPath, [script, dir, ...flags], { encoding: "utf8", stdio: "pipe" });
const buildError = (dir, ...flags) => {
    try { build(dir, ...flags); } catch (e) { return String(e.stderr); }
    return "";
};
const read = (dir, name) => JSON.parse(fs.readFileSync(path.join(dir, name), "utf8"));

afterEach(() => dirs.splice(0).forEach((d) => fs.rmSync(d, { recursive: true, force: true })));

describe("build-lesson flow()", () => {
    it("emits a flowDiagram block with the flow data and the poster", () => {
        const dir = lesson({
            flows: { f: FLOW },
            assets: { images: { d: entry("https://res.cloudinary.com/d.png") } },
            source: `export default ({ flow }) => ({ _id: "l1", title: "T", content: [flow("f", { alt: "A", caption: "C", poster: "d" })] });`,
        });
        build(dir);
        const block = read(dir, "lesson.sanity.json").content[0];
        expect(block).toMatchObject({ _type: "flowDiagram", name: "f", alt: "A", caption: "C", title: "T", poster: { url: "https://res.cloudinary.com/d.png", width: 10, height: 20 } });
        expect(Object.keys(block.poster).sort()).toEqual(["height", "url", "width"]);
        expect(block.nodes).toHaveLength(2);
        expect(block.steps[1].send.kind).toBe("req");
        expect(block.keep).toBeUndefined();
        expect(block._key).toMatch(/^[0-9a-f]{12}$/);
    });

    it("fails on a missing flow file", () => {
        expect(buildError(lesson({ flows: {}, source: SRC("nope") }))).toMatch(/flows\/nope\.mjs not found/);
    });

    it("builds a lesson without a flows folder", () => {
        const dir = lesson({ source: `export default () => ({ _id: "l1", title: "T", content: [] });` });
        build(dir);
        expect(read(dir, "lesson.sanity.json").content).toEqual([]);
    });

    it("fails when alt is missing", () => {
        const dir = lesson({ flows: { f: FLOW }, source: `export default ({ flow }) => ({ _id: "l1", title: "T", content: [flow("f", {})] });` });
        expect(buildError(dir)).toMatch(/flow "f": alt is required/);
    });

    it("fails on an unknown poster image", () => {
        const dir = lesson({ flows: { f: FLOW }, source: `export default ({ flow }) => ({ _id: "l1", title: "T", content: [flow("f", { alt: "A", poster: "zz" })] });` });
        expect(buildError(dir)).toMatch(/image "zz" is not in assets\.json/);
    });

    it("fails on an invalid flow", () => {
        expect(buildError(lesson({ flows: { f: FLOW.replace('kind: "store"', 'kind: "blob"') }, source: SRC("f") }))).toMatch(/unknown node kind "blob"/);
    });

    it("fails when text is given without --locale", () => {
        const dir = lesson({ flows: { f: FLOW }, source: `export default ({ flow }) => ({ _id: "l1", title: "T", content: [flow("f", { alt: "A", text: { title: "x" } })] });` });
        expect(buildError(dir)).toMatch(/flow "f": text is only valid with --locale/);
    });

    it("--locale vi merges the text map", () => {
        const dir = lesson({
            flows: { f: FLOW },
            source: SRC("f"),
            vi: `export default ({ flow }) => ({ title: "T", content: [flow("f", { alt: "A", text: { title: "Tiêu đề", "nodes.a": "API", "nodes.b": "CSDL", "steps.0.caption": "bắt đầu", "steps.1.caption": "ghi" } })] });`,
        });
        build(dir, "--locale", "vi");
        const block = read(dir, "lesson.sanity.vi.json").content[0];
        expect(block.title).toBe("Tiêu đề");
        expect(block.nodes[1].label).toBe("CSDL");
        expect(block.links[0].label).toBe("SQL");
        expect(block.keep).toBeUndefined();
    });

    it("--locale vi fails without a text map", () => {
        const dir = lesson({ flows: { f: FLOW }, source: SRC("f"), vi: `export default ({ flow }) => ({ title: "T", content: [flow("f", { alt: "A" })] });` });
        expect(buildError(dir, "--locale", "vi")).toMatch(/flow "f" \(vi\): text is required/);
    });
});

const CELLS = `export default { title: "Q", keep: ["enqueue", "deliver", "m1"],
  nodes: [{ id: "a", kind: "service", label: "API", at: [0, 3] }, { id: "w", kind: "service", label: "Wk", at: [6, 3] }],
  rows: [{ id: "jobs", label: "jobs", tone: "event", at: [3.5, 3], dir: "-x", size: 3 }],
  items: [{ id: "m1", label: "m1" }],
  links: [{ from: "a", to: "jobs", kind: "event", label: "enqueue" }, { from: "jobs", to: "w", kind: "job", label: "deliver" }],
  steps: [{ caption: "start", add: ["a", "w"], connect: ["a-jobs", "jobs-w"] }, { caption: "push", push: { row: "jobs", item: "m1", from: "a" } }] };`;
const viText = (item) => `{ title: "Q", "nodes.a": "API", "nodes.w": "Thợ", "rows.jobs": "việc", "items.m1": "${item}", "steps.0.caption": "bắt đầu", "steps.1.caption": "xếp" }`;

describe("build-lesson cell flows", () => {
    it("builds a cell flow and its vi translation", () => {
        const dir = lesson({ flows: { f: CELLS }, source: SRC("f"), vi: `export default ({ flow }) => ({ title: "T", content: [flow("f", { alt: "A", text: ${viText("t1")} })] });` });
        build(dir, "--locale", "vi");
        expect(read(dir, "lesson.sanity.vi.json").content[0].items[0].label).toBe("t1");
    });
    it("fails the build when a vi item label is longer than 6 characters", () => {
        const dir = lesson({ flows: { f: CELLS }, source: SRC("f"), vi: `export default ({ flow }) => ({ title: "T", content: [flow("f", { alt: "A", text: ${viText("tin nhắn")} })] });` });
        expect(buildError(dir, "--locale", "vi")).toMatch(/longer than 6 characters/);
    });
});

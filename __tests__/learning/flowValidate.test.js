import { describe, expect, it } from "vitest";
import { translateFlow, validateFlow } from "@/lib/flow/validate.mjs";

const base = () => ({
    title: "T", keep: ["SQL"],
    nodes: [{ id: "a", kind: "service", label: "API", icon: "globe", at: [0, 2] }, { id: "b", kind: "store", label: "DB", at: [2, 2], resource: { kind: "table", label: "rows" } }, { id: "c", kind: "queue", label: "Q", at: [4, 2] }],
    links: [{ from: "a", to: "b", kind: "sql", label: "SQL", both: true }, { from: "b", to: "c", kind: "event", label: "publish" }],
    steps: [
        { caption: "start", add: ["a", "b", "c"], connect: ["a-b", "b-c"] },
        { caption: "write", send: { from: "a", to: "b", kind: "req" }, effect: { node: "b", state: "ok", label: "saved" } },
    ],
});
const bad = (edit) => { const f = base(); edit(f); return () => validateFlow(f, "x"); };

describe("validateFlow", () => {
    it("accepts a valid flow", () => expect(validateFlow(base(), "x").nodes).toHaveLength(3));
    it("rejects an unknown kind", () => expect(bad((f) => { f.nodes[0].kind = "blob"; })).toThrow('flow "x": unknown node kind "blob"'));
    it("rejects an unknown icon", () => expect(bad((f) => { f.nodes[0].icon = "nope"; })).toThrow('unknown icon "nope"'));
    it("rejects two nodes on one cell", () => expect(bad((f) => { f.nodes[1].at = [0, 2]; })).toThrow('nodes "a" and "b" share cell 0,2'));
    it("rejects a label that will not fit the block", () => expect(bad((f) => { f.nodes[0].label = "x".repeat(16); })).toThrow("is longer than 15 characters"));
    it("rejects blocks too close for an arrow", () => expect(bad((f) => { f.nodes[1].at = [1, 2]; })).toThrow('link "a-b" has no room for an arrow'));
    it("rejects a flow with no steps", () => expect(bad((f) => { f.steps = []; })).toThrow("has no steps"));
    it("rejects a non-positive step ms", () => expect(bad((f) => { f.steps[0].ms = 0; })).toThrow("step 0: ms must be a positive number"));
    it("rejects a node with no label", () => expect(bad((f) => { f.nodes[2].label = ""; })).toThrow('node "c" has no label'));
    it("rejects a step without a caption", () => expect(bad((f) => { f.steps[1].caption = ""; })).toThrow("step 1 has no caption"));
    it("rejects an unknown link id", () => expect(bad((f) => { f.steps[0].connect = ["a-c"]; })).toThrow('step 0: unknown link "a-c"'));
    it("rejects a send to a node not on stage", () => expect(bad((f) => { f.steps[0].add = ["a", "c"]; f.steps[0].connect = []; })).toThrow('step 1: node "b" is not on stage'));
    it("rejects a send with no connected link", () => expect(bad((f) => { f.steps[0].connect = ["b-c"]; })).toThrow('step 1: no connected link between "a" and "b"'));
    it("rejects a send against a one-way link", () => expect(bad((f) => { f.steps[1].send = { from: "c", to: "b", kind: "res" }; })).toThrow('step 1: link "b-c" is one-way'));
    it("rejects a send to a node after it was removed", () => expect(bad((f) => { f.steps[1].disconnect = ["a-b", "b-c"]; f.steps[1].remove = ["b"]; f.steps.push({ caption: "again", send: { from: "a", to: "b", kind: "req" } }); })).toThrow('step 2: node "b" is not on stage'));
    it("rejects an unknown id in remove", () => expect(bad((f) => { f.steps[1].remove = ["zz"]; })).toThrow('step 1: unknown node "zz"'));
    it("allows a send in the same step as the disconnect of its link", () => expect(bad((f) => { f.steps[1].disconnect = ["a-b"]; })).not.toThrow());
    it("rejects a send over a link in the step after its disconnect", () => expect(bad((f) => { f.steps[1].disconnect = ["a-b"]; f.steps.push({ caption: "again", send: { from: "a", to: "b", kind: "req" } }); })).toThrow('step 2: no connected link between "a" and "b"'));
    it("allows a send after the link is connected again", () => expect(bad((f) => { f.steps[1].disconnect = ["a-b"]; f.steps.push({ caption: "re", connect: ["a-b"] }, { caption: "again", send: { from: "a", to: "b", kind: "req" } }); })).not.toThrow());
    it("rejects missing nodes with a clear error", () => expect(bad((f) => { delete f.nodes; })).toThrow('flow "x": nodes must be an array'));
    it("rejects a node without at", () => expect(bad((f) => { delete f.nodes[1].at; })).toThrow('node "b": at must be [gx, gy]'));
    it("rejects a null step", () => expect(bad((f) => { f.steps[1] = null; })).toThrow("step 1 is not an object"));
    it("allows a reverse send over a two-way link", () => expect(bad((f) => { f.steps[1].send = { from: "b", to: "a", kind: "res" }; f.steps[1].effect = undefined; })).not.toThrow());
    it("rejects a node with no kind", () => expect(bad((f) => { delete f.nodes[0].kind; })).toThrow('node "a" has no kind'));
    it("rejects a link with no kind", () => expect(bad((f) => { delete f.links[0].kind; })).toThrow('link "a-b" has no kind'));
    it("rejects a send with no kind", () => expect(bad((f) => { delete f.steps[1].send.kind; })).toThrow("step 1: send has no kind"));
    it("rejects a link with no label", () => expect(bad((f) => { delete f.links[1].label; })).toThrow('link "b-c" has no label'));
    it("rejects a resource with no label", () => expect(bad((f) => { delete f.nodes[1].resource.label; })).toThrow('node "b": resource has no label'));
    it("rejects an effect with no label", () => expect(bad((f) => { delete f.steps[1].effect.label; })).toThrow("step 1: effect has no label"));
    it("rejects an effect label longer than 24 characters", () => expect(bad((f) => { f.steps[1].effect.label = "x".repeat(25); })).toThrow("is longer than 24 characters"));
    it("rejects a connect before both ends are on stage", () => expect(bad((f) => { f.steps[0].add = ["a", "b"]; f.steps[0].connect = ["a-b", "b-c"]; })).toThrow('step 0: link "b-c" connects a node not on stage'));
    it("rejects removing a node that still has a connected link", () => expect(bad((f) => { f.steps[1].disconnect = ["a-b"]; f.steps[1].remove = ["b"]; })).toThrow('step 1: node "b" still has connected link "b-c"'));
    it("rejects a node id that is not a word", () => expect(bad((f) => { f.nodes[2].id = "q-1"; f.links[1].to = "q-1"; f.steps[0].add[2] = "q-1"; f.steps[0].connect[1] = "b-q-1"; })).toThrow('node id "q-1" must start with a letter'));
    it("rejects a flow wider than 870 units", () => expect(bad((f) => { f.nodes[2].at = [8, 2]; })).toThrow('flow "x": too wide (1072 > 870 units): keep the gx - gy span at most 6'));
    it("rejects an actor with a resource", () => expect(bad((f) => { f.nodes[0].kind = "actor"; f.nodes[0].resource = { kind: "table", label: "t" }; })).toThrow('node "a": an actor has no resource'));});

describe("translateFlow", () => {
    const text = { title: "Tiêu đề", "nodes.a": "API", "nodes.b": "CSDL", "nodes.c": "Hàng đợi", "resources.b": "dòng", "links.b-c": "phát", "steps.0.caption": "bắt đầu", "steps.1.caption": "ghi", "steps.1.effect": "đã lưu" };
    it("replaces every learner-visible string and leaves structure alone", () => {
        const vi = translateFlow(base(), text, "vi", "x");
        expect(vi.nodes[1]).toMatchObject({ id: "b", label: "CSDL", at: [2, 2], resource: { kind: "table", label: "dòng" } });
        expect(vi.links[0].label).toBe("SQL"); // kept
        expect(vi.steps[1]).toMatchObject({ caption: "ghi", effect: { node: "b", state: "ok", label: "đã lưu" } });
    });
    it("does not mutate the source flow", () => { const f = base(); translateFlow(f, text, "vi", "x"); expect(f.nodes[1].label).toBe("DB"); });
    it("throws on a missing translation", () => { const { "steps.1.effect": _, ...rest } = text; expect(() => translateFlow(base(), rest, "vi", "x")).toThrow('no translation for "steps.1.effect"'); });
    it("translates a step resource override", () => {
        const f = base(); f.steps[1].resource = { b: "rows + more" };
        expect(translateFlow(f, { ...text, "steps.1.resource.b": "dòng + thêm" }, "vi", "x").steps[1].resource.b).toBe("dòng + thêm");
        expect(() => translateFlow(f, text, "vi", "x")).toThrow('no translation for "steps.1.resource.b"');
    });
    it("throws when text is not an object", () => expect(() => translateFlow(base(), null, "vi", "x")).toThrow('flow "x" (vi): text must be an object'));
    it("throws on a key that matches nothing", () => expect(() => translateFlow(base(), { ...text, "nodes.zz": "?" }, "vi", "x")).toThrow('unknown key "nodes.zz"'));
});

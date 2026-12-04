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

const cellsBase = () => ({
    title: "Q", keep: ["enqueue", "deliver", "m1", "m2", "m3"],
    nodes: [{ id: "a", kind: "service", label: "API", at: [0, 3] }, { id: "w", kind: "service", label: "Worker", at: [6, 3] }],
    rows: [{ id: "jobs", label: "jobs", tone: "event", at: [3.5, 3], dir: "-x", size: 3 }],
    items: [{ id: "m1", label: "m1" }, { id: "m2", label: "m2" }, { id: "m3", label: "m3" }],
    links: [{ from: "a", to: "jobs", kind: "event", label: "enqueue" }, { from: "jobs", to: "w", kind: "job", label: "deliver" }],
    steps: [
        { caption: "start", add: ["a", "w"], connect: ["a-jobs", "jobs-w"] },
        { caption: "enqueue", push: { row: "jobs", item: "m1", from: "a" } },
        { caption: "more", beats: [{ push: { row: "jobs", item: "m2" } }, { push: { row: "jobs", item: "m3" } }] },
        { caption: "deliver", pop: { row: "jobs", to: "w" }, ms: 3000 },
    ],
});
const badCells = (edit) => { const f = cellsBase(); edit(f); return () => validateFlow(f, "x"); };
const setup = { caption: "start", add: ["a", "w"], connect: ["a-jobs", "jobs-w"] };

describe("validateFlow cells and beats", () => {
    it("accepts a valid cells flow", () => expect(badCells(() => {})).not.toThrow());
    it("rejects a row id equal to a node id", () => expect(badCells((f) => { f.rows[0].id = "a"; })).toThrow('duplicate id "a"'));
    it("rejects an unknown tone", () => expect(badCells((f) => { f.rows[0].tone = "pink"; })).toThrow('unknown tone "pink"'));
    it("rejects an unknown dir", () => expect(badCells((f) => { f.rows[0].dir = "x"; })).toThrow('unknown dir "x"'));
    it("rejects more than 8 slots", () => expect(badCells((f) => { f.rows[0].size = 9; })).toThrow("at most 8 slots"));
    it("rejects a grid of more than 4 rows", () => expect(badCells((f) => { f.rows[0].size = [3, 5]; })).toThrow("at most 4 rows"));
    it("rejects a size that is not n or [cols, rows]", () => expect(badCells((f) => { f.rows[0].size = 0; })).toThrow("size must be"));
    it("rejects an at off the half grid", () => expect(badCells((f) => { f.rows[0].at = [1.25, 1]; })).toThrow("half grid units"));
    it("rejects an item id that is not a plain identifier (it goes into a clip id)", () => expect(badCells((f) => { f.items[0].id = "m 1"; })).toThrow('item id "m 1" must start with a letter'));
    it("rejects an item label longer than 6", () => expect(badCells((f) => { f.items[0].label = "message"; })).toThrow("longer than 6"));
    it("rejects a push into a full row", () => expect(badCells((f) => { f.rows[0].size = 2; f.steps = [setup, { caption: "1", push: { row: "jobs", item: "m1" } }, { caption: "2", push: { row: "jobs", item: "m2" } }, { caption: "3", push: { row: "jobs", item: "m3" } }]; })).toThrow('step 3: row "jobs" is full'));
    it("judges a full row beat by beat", () => expect(badCells((f) => { f.rows[0].size = 2; f.steps = [setup, { caption: "1", beats: [1, 2, 3].map((n) => ({ push: { row: "jobs", item: `m${n}` } })) }]; })).toThrow('step 1: row "jobs" is full'));
    it("rejects a pop of an empty row", () => expect(badCells((f) => { f.steps = [setup, { caption: "1", pop: { row: "jobs" } }]; })).toThrow('step 1: pop: row "jobs" is empty'));
    it("rejects a put into a taken slot", () => expect(badCells((f) => { f.steps = [setup, { caption: "1", put: { row: "jobs", slot: 0, item: "m1" } }, { caption: "2", put: { row: "jobs", slot: 0, item: "m2" } }]; })).toThrow("step 2: put: slot is taken"));
    it("rejects a move of an item not on stage", () => expect(badCells((f) => { f.steps = [setup, { caption: "1", move: { item: "m1", row: "jobs" } }]; })).toThrow('step 1: item "m1" is not on stage'));
    it("rejects a put outside the row", () => expect(badCells((f) => { f.steps = [setup, { caption: "1", put: { row: "jobs", slot: 3, item: "m1" } }]; })).toThrow('step 1: slot 3 is outside row "jobs"'));
    it("rejects a clear outside the row", () => expect(badCells((f) => { f.steps = [setup, { caption: "1", clear: { row: "jobs", slot: [0, 1] } }]; })).toThrow("is outside row"));
    it("rejects an unknown row and item", () => {
        expect(badCells((f) => { f.steps[1].push.row = "zz"; })).toThrow('step 1: unknown row "zz"');
        expect(badCells((f) => { f.steps[1].push.item = "zz"; })).toThrow('step 1: unknown item "zz"');
    });
    it("rejects a mark with an unknown state or tone", () => {
        expect(badCells((f) => { f.steps = [setup, { caption: "1", push: { row: "jobs", item: "m1" }, mark: { item: "m1", state: "bad" } }]; })).toThrow('unknown state "bad"');
        expect(badCells((f) => { f.steps = [setup, { caption: "1", mark: { item: "m1", state: "ok", tone: "pink" } }]; })).toThrow('unknown tone "pink"');
    });
    it("rejects two sends in one beat", () => {
        expect(badCells((f) => { f.steps[2].beats[0].send = [{ from: "a", to: "jobs", kind: "evt" }, { from: "a", to: "jobs", kind: "evt" }]; })).toThrow("one send per beat");
        expect(badCells((f) => { f.steps[2].beats[0].send = { from: "a", to: "jobs", kind: "evt" }; f.steps[2].beats[0].push.from = "a"; })).toThrow("one send per beat");
    });
    it("rejects an empty beats list", () => expect(badCells((f) => { f.steps[2].beats = []; })).toThrow("step 2: beats must not be empty"));
    it("rejects a cell action beside beats", () => expect(badCells((f) => { f.steps[2].push = { row: "jobs", item: "m1" }; })).toThrow('step 2: "push" must go inside a beat'));
    it("rejects a hold inside a beat", () => expect(badCells((f) => { f.steps[2].beats[0].hold = { row: "jobs", label: "w" }; })).toThrow("hold is a step-level key"));
    it("accepts a hold on a step", () => expect(badCells((f) => { f.steps[2].hold = { row: "jobs", label: "waiting" }; })).not.toThrow());
    it("rejects a step ms shorter than its cell motion", () => expect(badCells((f) => { f.steps[3].ms = 800; })).toThrow("step 3: ms 800 is shorter than its cell motion"));
    it("rejects a beat ms shorter than its cell motion", () => expect(badCells((f) => { f.steps[2].beats[0].ms = 500; })).toThrow("step 2: ms 500 is shorter than its cell motion"));
    it("splits a step ms over its beats when judging motion", () => expect(badCells((f) => { f.steps[2].ms = 1400; })).toThrow("step 2: ms 700 is shorter"));
    it("keeps effect.node nodes-only", () => expect(badCells((f) => { f.steps[1].effect = { node: "jobs", state: "ok", label: "x" }; })).toThrow('step 1: unknown node "jobs"'));
    it("rejects trays that overlap each other", () => expect(badCells((f) => { f.rows.push({ id: "dlq", label: "dlq", tone: "muted", at: [3.5, 3.5], dir: "-x", size: 2 }); })).toThrow("overlap"));
    it("rejects a tray that overlaps a block", () => expect(badCells((f) => { f.rows[0].at = [0.5, 3]; })).toThrow("overlap"));
    it("rejects a row tag with no free spot", () => expect(badCells((f) => { f.rows[0].label = "x".repeat(60); f.nodes.push({ id: "b", kind: "service", label: "B", at: [3, 5] }); })).toThrow("no free spot for row jobs"));
    it("rejects an arrow node to row with no room", () => expect(badCells((f) => { f.rows[0].at = [2, 3]; })).toThrow('link "a-jobs" has no room for an arrow'));
    it("counts trays in the width budget", () => expect(badCells((f) => { f.rows[0].at = [8, 0]; f.rows[0].size = 8; f.links = []; f.steps = [{ caption: "s", add: ["a", "w"] }]; })).toThrow("too wide"));
});

describe("translateFlow cells", () => {
    const text = { title: "Hàng", "nodes.a": "API", "nodes.w": "Thợ", "rows.jobs": "việc", "items.m1": "m1", "items.m2": "m2", "items.m3": "m3", "steps.0.caption": "bắt đầu", "steps.1.caption": "xếp", "steps.2.caption": "thêm", "steps.3.caption": "giao" };
    it("translates rows and items", () => {
        const vi = translateFlow(cellsBase(), { ...text, "items.m1": "t1" }, "vi", "x");
        expect(vi.rows[0].label).toBe("việc");
        expect(vi.items[0].label).toBe("t1");
    });
    it("throws when an item has no translation", () => {
        const f = cellsBase();
        f.keep = ["enqueue", "deliver"];
        const { "items.m1": _, ...rest } = text;
        expect(() => translateFlow(f, rest, "vi", "x")).toThrow('no translation for "items.m1"');
    });
    it("translates beat effect, beat mark and hold", () => {
        const f = cellsBase();
        f.steps[2].hold = { row: "jobs", label: "waiting" };
        f.steps[2].beats[0].mark = { item: "m1", state: "err", label: "failed" };
        f.steps[2].beats[1].effect = { node: "w", state: "err", label: "retry" };
        const all = { ...text, "steps.2.hold": "chờ", "steps.2.beats.0.mark": "lỗi", "steps.2.beats.1.effect": "thử" };
        const vi = translateFlow(f, all, "vi", "x");
        expect(vi.steps[2].hold.label).toBe("chờ");
        expect(vi.steps[2].beats[0].mark.label).toBe("lỗi");
        expect(vi.steps[2].beats[1].effect.label).toBe("thử");
        const { "steps.2.beats.0.mark": _, ...rest } = all;
        expect(() => translateFlow(f, rest, "vi", "x")).toThrow('no translation for "steps.2.beats.0.mark"');
    });
});

describe("validateFlow err tone (spec: a mark or move may tint an item red)", () => {
    it("accepts err as a mark tone and a move tone", () => {
        expect(badCells((f) => { f.steps = [setup, { caption: "1", push: { row: "jobs", item: "m1" }, mark: { item: "m1", state: "err", tone: "err" } }]; })).not.toThrow();
        expect(badCells((f) => { f.rows.push({ id: "dlq", label: "dlq", tone: "muted", at: [3.5, 1], dir: "-x", size: 2 }); f.steps = [setup, { caption: "1", push: { row: "jobs", item: "m1" } }, { caption: "2", move: { item: "m1", row: "dlq", tone: "err" } }]; })).not.toThrow();
    });
    it("still rejects err as a row tone", () => expect(badCells((f) => { f.rows[0].tone = "err"; })).toThrow('unknown tone "err"'));
});

describe("validateFlow cell placement", () => {
    const dlq = (f) => f.rows.push({ id: "dlq", label: "dlq", tone: "muted", at: [3.5, 1], dir: "-x", size: 2 });
    it("rejects a move onto an occupied slot", () => expect(badCells((f) => { dlq(f); f.steps = [setup, { caption: "1", push: { row: "jobs", item: "m1" } }, { caption: "2", put: { row: "dlq", slot: 0, item: "m2" } }, { caption: "3", move: { item: "m1", row: "dlq", slot: 0 } }]; })).toThrow("step 3: move: slot is taken"));
    it("rejects a push or put of an item already on stage", () => {
        expect(badCells((f) => { f.steps = [setup, { caption: "1", push: { row: "jobs", item: "m1" } }, { caption: "2", push: { row: "jobs", item: "m1" } }]; })).toThrow('step 2: push: item "m1" is already on stage');
        expect(badCells((f) => { f.steps = [setup, { caption: "1", push: { row: "jobs", item: "m1" } }, { caption: "2", put: { row: "jobs", slot: 2, item: "m1" } }]; })).toThrow('step 2: put: item "m1" is already on stage');
    });
    it("lets an item that left the stage come back", () => expect(badCells((f) => { f.steps = [setup, { caption: "1", push: { row: "jobs", item: "m1" } }, { caption: "2", pop: { row: "jobs" } }, { caption: "3", push: { row: "jobs", item: "m1" } }]; })).not.toThrow());
    it("walks the cells of a flow with items but no rows", () => expect(badCells((f) => { f.rows = []; f.links = []; f.steps = [{ caption: "start", add: ["a", "w"] }, { caption: "1", mark: { item: "m1", state: "ok" } }]; })).toThrow('step 1: item "m1" is not on stage'));
});

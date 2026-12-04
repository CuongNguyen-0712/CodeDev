import { describe, expect, it } from "vitest";
import { buildTimeline, restTime, sceneAt, stepAt } from "@/lib/flow/timeline.mjs";

const flow = {
    nodes: [{ id: "a", kind: "service", at: [0, 0] }, { id: "b", kind: "store", at: [2, 0], resource: { kind: "table", label: "t1" } }],
    links: [{ from: "a", to: "b", kind: "sql", label: "SQL", both: true }],
    steps: [
        { caption: "c0", add: ["a", "b"], connect: ["a-b"] },
        { caption: "c1", send: { from: "a", to: "b", kind: "req" }, effect: { node: "b", state: "ok", label: "COMMIT" } },
        { caption: "c2", send: { from: "b", to: "a", kind: "res" } },
        { caption: "c3", send: { from: "a", to: "b", kind: "evt", lost: true }, effect: { node: "a", state: "err", label: "down" } },
        { caption: "c4", disconnect: ["a-b"], resource: { b: "t1 + t2" } },
        { caption: "c5", remove: ["b"] },
    ],
};
const tl = buildTimeline(flow);
const start = (i) => tl.steps[i].start;

describe("flow timeline", () => {
    it("schedules steps by content", () => {
        expect(tl.steps.map((s) => s.ms)).toEqual([1800, 1900, 1700, 2300, 1500, 1500]);
        expect(tl.total).toBe(10700);
        expect(stepAt(tl, start(2) + 1)).toBe(2);
    });

    it("clamps time outside the run", () => {
        expect(sceneAt(tl, -500).step).toBe(0);
        expect(sceneAt(tl, 1e9).step).toBe(5);
        expect(stepAt(tl, 1e9)).toBe(5);
    });

    it("nothing is on stage at t = 0, everything added is by the end of step 0", () => {
        expect(sceneAt(tl, 0).nodes.a.enter).toBe(0);
        const s = sceneAt(tl, start(1));
        expect(s.nodes.a.enter).toBe(1); expect(s.nodes.b.enter).toBe(1); expect(s.links["a-b"].drawn).toBe(1);
    });

    it("a send moves the dot, then the target reacts", () => {
        const mid = sceneAt(tl, start(1) + 1900 * 0.3);
        expect(mid.dot).toMatchObject({ link: "a-b", reverse: false, kind: "req" });
        expect(mid.dot.at).toBeGreaterThan(0); expect(mid.dot.at).toBeLessThan(1);
        expect(mid.nodes.b.state).toBe(null);
        const late = sceneAt(tl, restTime(tl, 1));
        expect(late.nodes.b).toMatchObject({ state: "ok", stateLabel: "COMMIT" });
        expect(late.nodes.b.stateT).toBeCloseTo(0.5, 1);
    });

    it("a reverse send over a two-way link reports reverse", () => {
        expect(sceneAt(tl, start(2) + 300).dot).toMatchObject({ link: "a-b", reverse: true, kind: "res" });
    });

    it("a lost send stops before the target", () => {
        const s = sceneAt(tl, start(3) + 2300 * 0.39);
        expect(s.dot.lost).toBe(true); expect(s.dot.at).toBeLessThanOrEqual(0.55);
    });

    it("a lost dot halts mid-arrow, fades, then goes", () => {
        const at = (f) => sceneAt(tl, start(3) + 2300 * f).dot;
        expect(at(0.39).at).toBeGreaterThan(0.5); expect(at(0.39).at).toBeLessThanOrEqual(0.55); expect(at(0.39).fade).toBe(0);
        expect(at(0.55).at).toBe(0.55); expect(at(0.55).fade).toBeCloseTo(0.5, 1);
        expect(at(0.75)).toBe(null);
        expect(sceneAt(tl, start(1) + 100).dot.fade).toBe(0);
    });

    it("restTime stays inside its own step", () => {
        tl.steps.forEach((_, i) => expect(sceneAt(tl, restTime(tl, i)).step).toBe(i));
    });

    it("disconnect, resource change and remove", () => {
        expect(sceneAt(tl, start(4) + 100).links["a-b"]).toMatchObject({ removing: true });
        expect(sceneAt(tl, start(4) + 100).resources.b).toBe("t1");
        expect(sceneAt(tl, start(5)).links["a-b"].drawn).toBe(0);
        expect(sceneAt(tl, start(5)).resources.b).toBe("t1 + t2");
        expect(sceneAt(tl, tl.total).nodes.b.enter).toBe(0);
    });

    it("lengthens a step that adds more than fits in 1800 ms", () => {
        const many = { nodes: [0, 1, 2, 3, 4, 5, 6, 7].map((i) => ({ id: `n${i}`, kind: "service", at: [i * 2, 0] })), links: [], steps: [{ caption: "c", add: ["n0", "n1", "n2", "n3", "n4", "n5", "n6", "n7"] }] };
        // last node starts at 7 * 150, lands 650 later, plus 300 of rest
        expect(buildTimeline(many).total).toBe(7 * 150 + 650 + 300);
    });

    it("throws on an id the flow does not have", () => {
        expect(() => buildTimeline({ ...flow, steps: [{ caption: "c", add: ["zz"] }] })).toThrow('unknown node "zz"');
        expect(() => buildTimeline({ ...flow, steps: [{ caption: "c", connect: ["a-zz"] }] })).toThrow('unknown link "a-zz"');
    });

    it("a caption-only step is valid", () => {
        const t2 = buildTimeline({ ...flow, steps: [{ caption: "only" }] });
        expect(t2.total).toBe(1500); expect(sceneAt(t2, 700).dot).toBe(null);
    });
});

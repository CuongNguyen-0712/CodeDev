import { describe, expect, it } from "vitest";
import { buildTimeline, restTime, sceneAt } from "@/lib/flow/timeline.mjs";
import { linkSegment, project, rowSlot } from "@/lib/flow/geometry.mjs";

const flow = {
    nodes: [{ id: "producer", kind: "service", at: [-1, 1] }, { id: "worker", kind: "service", at: [5.5, 1] }],
    rows: [
        { id: "jobs", label: "jobs", tone: "event", at: [3.5, 1], dir: "-x", size: 5 },
        { id: "dlq", label: "jobs.dlq", tone: "muted", at: [4, 2.5], dir: "-x", size: 3 },
    ],
    items: ["m1", "m2", "m3", "m4"].map((id) => ({ id, label: id })),
    links: [
        { from: "producer", to: "jobs", kind: "event", label: "publish" },
        { from: "jobs", to: "worker", kind: "event", label: "deliver" },
        { from: "jobs", to: "dlq", kind: "event", label: "dead" },
    ],
    steps: [
        { caption: "s0", add: ["producer", "worker"], connect: ["producer-jobs", "jobs-worker", "jobs-dlq"] },
        ...[1, 2, 3, 4].map((n) => ({ caption: `push m${n}`, push: { row: "jobs", item: `m${n}` } })),
        { caption: "pop", pop: { row: "jobs" } },
        { caption: "send from row", send: { from: "jobs", to: "worker", kind: "req" } },
        { caption: "hold", hold: { row: "jobs", label: "waiting" }, beats: [1, 2].map((n) => ({ send: { from: "jobs", to: "worker", kind: "req" }, effect: { node: "worker", state: "err", label: `retry ${n}` }, mark: { item: "m2", state: "err" } })) },
        { caption: "mark", mark: { item: "m2", state: "err", tone: "err" } },
        { caption: "move", move: { item: "m2", row: "dlq" } },
    ],
};
const tl = buildTimeline(flow);
const LAND_MS = 650;
const S = { pop: 5, send: 6, hold: 7, mark: 8, move: 9 };
const at = (t) => sceneAt(tl, t).items;

describe("flow cells", () => {
    it("push lands each item at the next tail slot", () => {
        for (let n = 1; n <= 4; n++) {
            const items = at(restTime(tl, n));
            for (let k = 1; k <= n; k++) expect(items[`m${k}`]).toMatchObject({ row: "jobs", slot: k - 1, enter: 1 });
            expect(items[`m${n + 1}`]).toBeUndefined();
        }
    });

    it("pop shifts the rest one slot, and every restTime sits on whole slots", () => {
        const items = at(restTime(tl, S.pop));
        expect(items.m1.leave).toBe(1);
        expect([items.m2.slot, items.m3.slot, items.m4.slot]).toEqual([0, 1, 2]);
        for (let i = 0; i < tl.steps.length; i++) for (const it of Object.values(at(restTime(tl, i)))) { expect(Number.isInteger(it.slot)).toBe(true); expect(it.arc).toBeNull(); }
    });

    it("mid-shift an item is between two slots", () => {
        const m3 = at(tl.steps[S.pop].start + 250).m3;
        expect(m3.slot).toBeGreaterThan(1); expect(m3.slot).toBeLessThan(2);
    });

    it("a send from a row leaves the items alone", () => {
        const items = at(tl.steps[S.send].start + 800);
        expect(items.m2).toMatchObject({ slot: 0, enter: 1, leave: 0 });
        expect(sceneAt(tl, tl.steps[S.send].start + 800).dot).toMatchObject({ link: "jobs-worker" });
    });

    it("mark tone holds until the move, then the new row's tone", () => {
        expect(at(restTime(tl, S.mark)).m2.tone).toBe("err");
        const t0 = tl.steps[S.move].start, mid = at(t0 + 450).m2;
        expect(mid.tone).toBe("err"); expect(mid.arc.t).toBeGreaterThan(0); expect(mid.arc.t).toBeLessThan(1);
        const seg = linkSegment(flow.rows[0], flow.rows[1]);
        expect(mid.arc.link).toBe("jobs-dlq");
        expect(mid.arc.via).toEqual([{ x: seg.x1, y: seg.y1 }, { x: seg.x2, y: seg.y2 }]);
        expect(mid.arc.from).toEqual(project(rowSlot(flow.rows[0], 0)));
        const done = at(t0 + 900);
        expect(done.m2).toMatchObject({ row: "dlq", slot: 0, tone: "muted", arc: null });
        expect([done.m3.slot, done.m4.slot]).toEqual([0, 1]);
    });

    it("a landing shows an unlabelled recv ring for 500 ms", () => {
        const t0 = tl.steps[1].start;
        expect(at(t0 + 649).m1.state).toBeNull();
        expect(at(t0 + 650).m1).toMatchObject({ state: "recv", stateLabel: null });
        expect(at(t0 + 1149).m1.state).toBe("recv");
        expect(at(t0 + 1150).m1.state).toBeNull();
    });

    it("hold puts all but the head in work, labelled on slot 1 only", () => {
        const t = tl.steps[S.hold].start + 100, { items } = sceneAt(tl, t), hold = sceneAt(tl, t).hold;
        expect(hold).toEqual({ jobs: "waiting", dlq: null });
        expect(items.m3).toMatchObject({ state: "work", stateLabel: "waiting" });
        expect(items.m4).toMatchObject({ state: "work", stateLabel: null });
        expect(items.m2.state).not.toBe("work");
        expect(sceneAt(tl, tl.steps[S.mark].start).hold.jobs).toBeNull();
        expect(sceneAt(tl, tl.steps[S.mark].start).items.m3.state).toBeNull();
    });

    it("a push or pop with a dot waits for the dot to land", () => {
        const f = { ...flow, steps: [{ caption: "a", add: ["producer"], connect: ["producer-jobs"] }, { caption: "p", push: { row: "jobs", item: "m1", from: "producer" } }] };
        const t = buildTimeline(f), b = t.steps[1];
        expect(b.ms).toBe(1970);
        const landAt = b.start + 0.6 * b.ms;
        expect(sceneAt(t, landAt - 1).items.m1).toBeUndefined();
        expect(sceneAt(t, landAt + 325).items.m1.enter).toBeCloseTo(0.5, 1);
        expect(sceneAt(t, restTime(t, 1)).items.m1).toMatchObject({ slot: 0, enter: 1 });
    });

    it("a mark on a push-from beat waits for the dot and leaves the recv ring", () => {
        const f = { ...flow, steps: [{ caption: "a", add: ["producer"], connect: ["producer-jobs"] }, { caption: "p", push: { row: "jobs", item: "m1", from: "producer" }, mark: { item: "m1", state: "ok", label: "saved" } }] };
        const t = buildTimeline(f), b = t.steps[1], land = b.start + 0.6 * b.ms;
        const it = (x) => sceneAt(t, x).items.m1;
        expect(it(land - 1)).toBeUndefined();
        expect(it(land + 100)).toMatchObject({ state: "ok", stateLabel: "saved" });   // mark window opens at the dot landing
        expect(it(land + LAND_MS)).toMatchObject({ state: "recv", stateLabel: null });
    });

    it("push lands after the last item, not in a hole left by clear", () => {
        const f = { ...flow, steps: [
            { caption: "a", add: ["producer"] },
            ...[1, 2, 3].map((n) => ({ caption: `p${n}`, push: { row: "jobs", item: `m${n}` } })),
            { caption: "c", clear: { row: "jobs", slot: 1 } },
            { caption: "p4", push: { row: "jobs", item: "m4" } },
        ] };
        const t = buildTimeline(f), items = sceneAt(t, restTime(t, 5)).items;
        expect([items.m1.slot, items.m3.slot, items.m4.slot]).toEqual([0, 2, 3]);
    });

    it("a flow without rows has empty cells", () => {
        const t = buildTimeline({ nodes: flow.nodes, links: [], steps: [{ caption: "x", add: ["producer"] }] });
        expect(sceneAt(t, 100)).toMatchObject({ items: {}, hold: {} });
    });
});

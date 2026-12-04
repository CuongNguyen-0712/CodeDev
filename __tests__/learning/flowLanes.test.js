import { describe, expect, it } from "vitest";
import outbox from "@/content/courses/nodejs-high-performance/06-transactional-outbox/flows/outbox.mjs";
import { engineFor } from "@/lib/flow/engine.mjs";
import { U, project } from "@/lib/flow/geometry.mjs";
import { badgeWidth } from "@/lib/flow/tags.mjs";
import { LANE_W, buildLanes, laneLayout, lanesAt, lanesRestTime, stepAt as laneStepAt } from "@/lib/flow/lanes.mjs";
import { buildTimeline, restTime, sceneAt, stepAt } from "@/lib/flow/timeline.mjs";
import { translateFlow, validateFlow } from "@/lib/flow/validate.mjs";

const pilot = () => ({
    type: "timeline", title: "Debounce and throttle", span: 2000, tick: 500, keep: [],
    lanes: [{ id: "keys", label: "keys", tone: "http" }, { id: "debounce", label: "debounce", tone: "sql" }, { id: "throttle", label: "throttle", tone: "event" }],
    events: [
        ...[100, 220, 330, 450, 900, 1000, 1100, 1550].map((at) => ({ lane: "keys", at })),
        { lane: "debounce", at: 750, state: "ok", label: "API call" }, { lane: "debounce", at: 1400, state: "ok", label: "API call" }, { lane: "debounce", at: 1850, state: "ok", label: "API call" },
    ],
    timers: [{ lane: "debounce", ms: 300, resetBy: "keys", label: "wait" }],
    spans: [{ lane: "throttle", from: 100, to: 500, label: "locked" }, { lane: "throttle", from: 900, to: 1300, label: "locked" }, { lane: "throttle", from: 1550, to: 1950, label: "locked" }],
    skips: [{ lane: "throttle", at: 220 }, { lane: "throttle", at: 330 }],
    steps: [{ caption: "keys", until: 450 }, { caption: "debounce", until: 900 }, { caption: "again", until: 1550 }, { caption: "end", until: 2000 }],
});
const tl = buildLanes(pilot());
// Earliest playback time at which the playhead reads `target`.
const tAt = (target) => {
    let lo = 0, hi = tl.total;
    for (let k = 0; k < 60; k++) { const mid = (lo + hi) / 2; if (lanesAt(tl, mid).ms >= target) hi = mid; else lo = mid; }
    return hi;
};

describe("lanesAt", () => {
    it("shows the running timer, clipped to the playhead", () => {
        const { timers } = lanesAt(tl, tAt(400));
        expect(timers).toHaveLength(1);
        expect(timers[0].lane).toBe("debounce"); expect(timers[0].from).toBe(330); expect(timers[0].to).toBeCloseTo(400, 1);
    });
    it("fades a timer that ran out, then starts a new one", () => {
        const [ended] = lanesAt(tl, tAt(760)).timers;
        expect(ended).toMatchObject({ from: 450, to: 750 }); expect(ended.fade).toBeGreaterThan(0); expect(ended.fade).toBeLessThan(1);
        expect(lanesAt(tl, tAt(900) + 5).timers.map((t) => t.from)).toEqual([900]);
    });
    it("grows spans and keeps them", () => {
        const spans = lanesAt(tl, tAt(1200)).spans;
        expect(spans.map((s) => s.from)).toEqual([100, 900]);
        expect(spans[0].to).toBe(500); expect(spans[1].to).toBeCloseTo(1200, 1);
    });
    it("lists skips at or before the playhead", () => {
        expect(lanesAt(tl, tAt(250)).skips).toEqual([{ lane: "throttle", at: 220 }]);
    });
    it("rests with every event up to until landed", () => {
        const s = lanesAt(tl, lanesRestTime(tl, 1));
        expect(s.ms).toBe(900); expect(s.step).toBe(1);
        const seen = s.events.map((e) => e.at).sort((a, b) => a - b);
        expect(seen).toEqual([100, 220, 330, 450, 750, 900]);
        expect(s.events.every((e) => e.enter === 1)).toBe(true);
    });
    it("drops lanes in during the first step only", () => {
        expect(lanesAt(tl, 0).enter).toBe(0); expect(lanesAt(tl, 350).enter).toBeCloseTo(0.5);
        expect(lanesAt(tl, 700).enter).toBe(1); expect(lanesAt(tl, tl.steps[1].start).enter).toBe(1);
        expect(lanesAt(tl, 300).ms).toBe(0);
    });
    it("rings recv, or the event state, 220 ms after the drop", () => {
        const at = (ms, plus) => lanesAt(tl, tAt(ms) + plus).events.find((e) => e.at === ms);
        expect(at(100, 100).state).toBeNull();
        expect(at(100, 520)).toMatchObject({ state: "recv", stateLabel: null });
        expect(at(750, 520)).toMatchObject({ state: "ok", stateLabel: "API call" });
        expect(at(100, 900).state).toBeNull();
    });
    it("carries labels and the timer definition index for the renderer", () => {
        const s = lanesAt(tl, lanesRestTime(tl, 1));
        expect(s.events.find((e) => e.at === 750)).toMatchObject({ label: "API call" });
        expect(s.events.find((e) => e.at === 100).label).toBeNull();
        expect(s.spans[0]).toMatchObject({ label: "locked" });
        expect(lanesAt(tl, tAt(400)).timers[0]).toMatchObject({ timer: 0, label: "wait" });
    });
    it("stepAt names the step that holds t", () => {
        expect(laneStepAt(tl, 0)).toBe(0); expect(laneStepAt(tl, tl.steps[2].start)).toBe(2); expect(laneStepAt(tl, tl.total)).toBe(3);
    });
});

describe("buildLanes", () => {
    const dur = (until) => buildLanes({ ...pilot(), span: until, tick: until, events: [], timers: [], spans: [], skips: [], steps: [{ caption: "c", until }] }).steps[0].ms;
    it("scales a step to 2.8 x its window, clamped to 1200-4000", () => {
        expect(dur(450)).toBe(1260); expect(dur(100)).toBe(1200); expect(dur(2000)).toBe(4000);
    });
    it("honours an explicit ms and chains step windows", () => {
        const t = buildLanes({ ...pilot(), steps: pilot().steps.map((s, i) => (i === 1 ? { ...s, ms: 2000 } : s)) });
        expect(t.steps[1]).toMatchObject({ from: 450, until: 900, ms: 2000 });
        expect(t.steps[1].start).toBe(t.steps[0].start + 700 + t.steps[0].ms);
    });
});

describe("laneLayout", () => {
    it("keeps the width in budget and room for the tags", () => {
        for (const n of [1, 3, 5]) {
            const f = pilot(); f.lanes = Array.from({ length: n }, (_, i) => ({ id: `l${i}`, label: "debounce", tone: "http" }));
            const l = laneLayout(f);
            expect(l.viewBox.width).toBeLessThanOrEqual(870); expect(l.len).toBeGreaterThan(2);
            expect(l.gx(2000)).toBeCloseTo(l.len); expect(l.laneY(2)).toBeCloseTo(1.5);
        }
    });
    it("leaves room for the playhead's time badge at the end of the span", () => {
        for (const span of [2000, 20000]) {
            const f = pilot(); f.span = span; f.tick = span / 4;
            const { len, viewBox: vb } = laneLayout(f);
            const right = project([len, -(LANE_W / 2 + 0.1)]).x + badgeWidth(`${span} ms`) / 2;
            expect(right).toBeLessThanOrEqual(vb.x + vb.width);
            expect(vb.width).toBeLessThanOrEqual(870);
        }
    });
});

describe("validateTimeline", () => {
    const bad = (mut, re) => { const f = pilot(); mut(f); expect(() => validateFlow(f, "t")).toThrow(re); };
    it("accepts the pilot", () => { expect(validateFlow(pilot(), "t").type).toBe("timeline"); });
    it("rejects bad shapes", () => {
        bad((f) => { f.lanes = Array.from({ length: 6 }, (_, i) => ({ id: `l${i}`, label: "a", tone: "http" })); f.events = []; f.timers = []; f.spans = []; f.skips = []; }, /at most 5 lanes/);
        bad((f) => { f.events[0].at = 2500; }, /outside the span/);
        bad((f) => { f.steps[1].until = 300; }, /until/);
        bad((f) => { f.steps[3].until = 1900; }, /last step/);
        bad((f) => { f.tick = 300; }, /tick/);
        bad((f) => { f.events.find((e) => e.at === 750).at = 760; }, /timer/);
        bad((f) => { f.skips[0].lane = "nope"; }, /unknown lane/);
        bad((f) => { f.skips[0].at = 2100; }, /outside the span/);
        bad((f) => { f.steps[1].ms = 500; }, /ms must be at least/);
        bad((f) => { f.lanes[0].label = "x".repeat(60); }, /too wide/);
    });
});

describe("translateFlow on a timeline", () => {
    const text = { title: "T", "lanes.keys": "phim", "lanes.debounce": "d", "lanes.throttle": "t", "events.8.label": "goi", "events.9.label": "goi", "events.10.label": "goi", "timers.0.label": "cho", "spans.0.label": "khoa", "spans.1.label": "khoa", "spans.2.label": "khoa", "steps.0.caption": "a", "steps.1.caption": "b", "steps.2.caption": "c", "steps.3.caption": "d" };
    it("translates labels and captions", () => {
        const out = translateFlow(pilot(), text, "vi", "t");
        expect(out.lanes[0].label).toBe("phim"); expect(out.events[8].label).toBe("goi"); expect(out.steps[3].caption).toBe("d");
    });
    it("throws on a missing or unknown key", () => {
        const { "lanes.keys": _, ...rest } = text;
        expect(() => translateFlow(pilot(), rest, "vi", "t")).toThrow('no translation for "lanes.keys"');
        expect(() => translateFlow(pilot(), { ...text, extra: "x" }, "vi", "t")).toThrow('unknown key "extra"');
    });
});

describe("engineFor", () => {
    it("picks the engine by type", () => {
        const e = engineFor(outbox);
        expect(e.build).toBe(buildTimeline); expect(e.stepAt).toBe(stepAt); expect(e.restTime).toBe(restTime); expect(e.sceneAt).toBe(sceneAt);
        const l = engineFor(pilot());
        expect(l.build).toBe(buildLanes); expect(l.stepAt).toBe(laneStepAt); expect(l.restTime).toBe(lanesRestTime); expect(l.sceneAt).toBe(lanesAt);
    });
});

describe("timeline unit", () => {
    const withUnit = (over) => ({ ...pilot(), ...over });
    it("the viewBox clears the playhead badge for unit min and a long span", () => {
        const flow = withUnit({ unit: "min", span: 1000000, tick: 500000, events: [], timers: [], spans: [], skips: [], steps: [{ caption: "a", until: 1000000 }] });
        const { len, viewBox } = laneLayout(flow);
        // 24 = the layout's right margin: the badge for "min" is wider than for "ms", so the edge must move out
        const right = (len + LANE_W / 2 + 0.1) * U + badgeWidth("1000000 min") / 2 + 24;
        expect(viewBox.x + viewBox.width).toBeGreaterThanOrEqual(right - 1e-9);
    });
    it("accepts ms, s, min, h and no unit; rejects anything else", () => {
        for (const unit of [undefined, "ms", "s", "min", "h"]) expect(() => validateFlow(withUnit({ unit }), "t")).not.toThrow();
        expect(() => validateFlow(withUnit({ unit: "days" }), "t")).toThrow(/unit.*"days".*ms, s, min, h/);
    });
    it("unit is not a translation key", () => {
        const en = withUnit({ unit: "min" });
        const text = { title: "T", "lanes.keys": "k", "lanes.debounce": "d", "lanes.throttle": "t", "events.8.label": "x", "events.9.label": "x", "events.10.label": "x", "timers.0.label": "w", "spans.0.label": "l", "spans.1.label": "l", "spans.2.label": "l", "steps.0.caption": "a", "steps.1.caption": "b", "steps.2.caption": "c", "steps.3.caption": "d" };
        expect(translateFlow(en, text, "vi", "t").unit).toBe("min");
    });
});

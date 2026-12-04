import poison from "@/content/courses/background-jobs-messaging/07-poison-message/flows/poison.mjs";
import viLesson from "@/content/courses/background-jobs-messaging/07-poison-message/lesson.vi.mjs";
import debounce from "@/content/courses/frontend-web-performance/03-debounce-throttle/flows/debounce.mjs";
import debounceVi from "@/content/courses/frontend-web-performance/03-debounce-throttle/lesson.vi.mjs";
import { describe, expect, it } from "vitest";
import { viewBox } from "@/lib/flow/geometry.mjs";
import { buildTimeline, restTime, sceneAt } from "@/lib/flow/timeline.mjs";
import { buildLanes, laneLayout, lanesAt, lanesRestTime, translateTimeline, validateTimeline } from "@/lib/flow/lanes.mjs";
import { translateFlow, validateFlow } from "@/lib/flow/validate.mjs";

// The vi text map lives in the lesson; capture it by running the lesson with a recording flow helper.
function flowCall(lesson, name) {
    const calls = {};
    const helpers = new Proxy({}, { get: (_, k) => (k === "flow" ? (n, o) => { calls[n] = o; return {}; } : () => ({})) });
    lesson(helpers);
    return calls[name];
}

describe("poison message pilot flow", () => {
    it("validates in English and, translated, in Vietnamese", () => {
        validateFlow(poison, "poison");
        const { text } = flowCall(viLesson, "poison");
        validateFlow(translateFlow(poison, text, "vi", "poison"), "poison");
    });

    it("fits the width budget", () => {
        expect(viewBox(poison.nodes, poison.rows).width).toBeLessThanOrEqual(870);
    });

    it("puts items where the captions say", () => {
        const tl = buildTimeline(poison), items = (i) => sceneAt(tl, restTime(tl, i)).items;
        expect(Object.keys(items(0))).toEqual(["m1", "m2", "m3", "m4"]);
        expect(items(0).m4).toMatchObject({ row: "jobs", slot: 3 });
        expect(items(1).m1.leave).toBe(1);
        expect(items(1).m2).toMatchObject({ row: "jobs", slot: 0 });
        expect(items(2).m2).toMatchObject({ row: "jobs", slot: 0, state: "err" });
        expect(items(3).m2).toMatchObject({ row: "jobs", slot: 0 });
        expect(items(4).m2).toMatchObject({ row: "dlq", slot: 0 });
        expect(items(4).m3.leave).toBe(1);
        expect(items(4).m4).toMatchObject({ row: "jobs", slot: 0, leave: 0 });
    });

    it("shows the waiting label on m3 while m2 is retried", () => {
        const tl = buildTimeline(poison), s = sceneAt(tl, restTime(tl, 3));
        expect(s.hold.jobs).toBe("waiting");
        expect(s.items.m3.stateLabel).toBe("waiting");
    });

    it("has the five steps of the mockup", () => {
        expect(poison.steps).toHaveLength(5);
    });
});

describe("debounce and throttle pilot timeline", () => {
    it("validates in English and, translated, in Vietnamese", () => {
        validateTimeline(debounce, "debounce");
        const { text } = flowCall(debounceVi, "debounce");
        validateTimeline(translateTimeline(debounce, text, "vi", "debounce"), "debounce");
    });

    it("fits the width budget", () => {
        expect(laneLayout(debounce).viewBox.width).toBeLessThanOrEqual(870);
    });

    it("shows 3 debounce calls and 3 throttle calls at the end", () => {
        const tl = buildLanes(debounce), s = lanesAt(tl, lanesRestTime(tl, 3));
        expect(s.events.filter((e) => e.lane === "debounce")).toHaveLength(3);
        expect(s.events.filter((e) => e.lane === "throttle")).toHaveLength(3);
    });

    it("counts events at each step the way the captions say", () => {
        const tl = buildLanes(debounce), at = (i) => lanesAt(tl, lanesRestTime(tl, i));
        const n = (s, lane) => s.events.filter((e) => e.lane === lane).length;
        expect(n(at(0), "keys")).toBe(4);
        expect(n(at(1), "debounce")).toBe(1);
        expect(n(at(2), "debounce")).toBe(1);
        expect(n(at(2), "throttle")).toBe(2);
        expect(n(at(3), "keys")).toBe(8);
    });
});

describe("poison pilot err tone", () => {
    it("m2 stays red from the failure until it moves to the DLQ", () => {
        const tl = buildTimeline(poison), tone = (i) => sceneAt(tl, restTime(tl, i)).items.m2.tone;
        expect([tone(1), tone(2), tone(3), tone(4)]).toEqual(["event", "err", "err", "muted"]);
    });
});


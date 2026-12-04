import poison from "@/content/courses/background-jobs-messaging/07-poison-message/flows/poison.mjs";
import viLesson from "@/content/courses/background-jobs-messaging/07-poison-message/lesson.vi.mjs";
import { describe, expect, it } from "vitest";
import { viewBox } from "@/lib/flow/geometry.mjs";
import { buildTimeline, restTime, sceneAt } from "@/lib/flow/timeline.mjs";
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

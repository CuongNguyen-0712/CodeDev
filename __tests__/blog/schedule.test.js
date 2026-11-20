import { describe, expect, it } from "vitest";

import { checkScheduleAt } from "@/lib/blog/schedule.mjs";

const now = new Date("2026-11-20T00:00:00Z");
const plus = (ms) => new Date(+now + ms).toISOString();
const MIN = 60000;

describe("checkScheduleAt", () => {
    it("rejects 4 minutes", () => expect(() => checkScheduleAt(plus(4 * MIN), now)).toThrow(expect.objectContaining({ status: 400 })));
    it("accepts 5 minutes", () => expect(checkScheduleAt(plus(5 * MIN), now)).toEqual(new Date(plus(5 * MIN))));
    it("accepts 365 days", () => expect(checkScheduleAt(plus(365 * 1440 * MIN), now)).toBeInstanceOf(Date));
    it("rejects 366 days", () => expect(() => checkScheduleAt(plus(366 * 1440 * MIN), now)).toThrow(expect.objectContaining({ status: 400 })));
    it("rejects garbage", () => expect(() => checkScheduleAt("nope", now)).toThrow(expect.objectContaining({ status: 400 })));
});

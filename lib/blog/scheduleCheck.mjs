import { ApiError } from "@/lib/error/apiError";
import { scheduleProblem } from "@/lib/blog/schedule.mjs";

const MESSAGES = {
    invalid: "Invalid schedule time",
    soon: "Schedule at least 5 minutes ahead",
    late: "Schedule at most 365 days ahead",
};

/** Server side: the schedule time as a Date, or ApiError 400. */
export function checkScheduleAt(value, now = new Date()) {
    const problem = scheduleProblem(value, now);
    if (problem) throw new ApiError(MESSAGES[problem], 400);
    return new Date(value);
}

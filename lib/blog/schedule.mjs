import { ApiError } from "@/lib/error/apiError";

const MIN = 60 * 1000;

export function checkScheduleAt(value, now = new Date()) {
    const at = new Date(value);
    if (Number.isNaN(+at)) throw new ApiError("Invalid schedule time", 400);
    if (at < new Date(+now + 5 * MIN)) throw new ApiError("Schedule at least 5 minutes ahead", 400);
    if (at > new Date(+now + 365 * 24 * 60 * MIN)) throw new ApiError("Schedule at most 365 days ahead", 400);
    return at;
}

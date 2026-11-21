// Pure schedule bounds, safe for the client bundle: no imports. The server's ApiError wrapper is in scheduleCheck.mjs.
export const SCHEDULE_MIN_MS = 5 * 60 * 1000;
export const SCHEDULE_MAX_MS = 365 * 24 * 60 * 60 * 1000;

/** null when `at` is 5 minutes to 365 days after `now`; otherwise "invalid", "soon" or "late". */
export function scheduleProblem(at, now = new Date()) {
    const time = +new Date(at);
    if (Number.isNaN(time)) return "invalid";
    if (time < +now + SCHEDULE_MIN_MS) return "soon";
    if (time > +now + SCHEDULE_MAX_MS) return "late";
    return null;
}

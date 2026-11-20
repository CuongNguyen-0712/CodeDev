import { ApiError } from "@/lib/error/apiError";

export function nextStatus({ current, submit, trusted, appealing, appealedAt, scheduleAt = null }) {
    const out = (status, appeal = false, scheduledAt = null) => ({ status, appeal, scheduledAt });
    if (!current || current === "draft" || current === "rejected") {
        if (scheduleAt && !submit) throw new ApiError("Scheduling needs a submit", 409);
        if (!submit) return out("draft");
        return out(trusted && !scheduleAt ? "published" : trusted ? "scheduled" : "pending", false, scheduleAt);
    }
    if (current === "scheduled" && scheduleAt) return out("scheduled", false, scheduleAt);   // reschedule
    if (scheduleAt) throw new ApiError("This post cannot be scheduled", 409);
    if (current === "pending") {
        if (appealedAt) throw new ApiError("This post is under review", 409);
        return out("pending");
    }
    if (current === "published" || current === "scheduled" || current === "archived") return out(current);
    if (current === "hidden" && appealing && !appealedAt) return out("pending", true);
    throw new ApiError(appealedAt ? "This post was hidden and its appeal was already used" : "This post was hidden; you can appeal once", 403);
}

// Approval of a post that carries a schedule: still in the future -> wait, otherwise go live.
export const approvedStatus = ({ scheduledAt, now = new Date() }) => (scheduledAt && new Date(scheduledAt) > now ? "scheduled" : "published");

'use server';

import { feedbackService } from "@/services/feedback.service";
import { ApiError } from "@/lib/error/apiError";
import { rateLimiters } from "@/lib/rateLimit";
import { runAction } from "@/lib/serverAction";

// Caps: title varchar(255) in the DB; feedback bounded so a guest cannot store megabytes.
const MAX_TITLE = 255;
const MAX_FEEDBACK = 5000;

// Guests may send feedback too (rate limited by IP).
export async function sendFeedbackAction({ title, feedback } = {}) {
    return runAction(async ({ userId }) => {
        if (!title?.trim() || !feedback?.trim()) {
            throw new ApiError("Title and feedback content are required.", 400);
        }
        if (title.trim().length > MAX_TITLE || feedback.trim().length > MAX_FEEDBACK) {
            throw new ApiError(`Title must be at most ${MAX_TITLE} characters and feedback at most ${MAX_FEEDBACK}.`, 400);
        }

        return feedbackService.createFeedback({
            sender: userId || 'anonymous',
            title: title.trim(),
            feedback: feedback.trim()
        });
    }, { auth: false, limiter: rateLimiters.feedback, context: "sendFeedbackAction" });
}

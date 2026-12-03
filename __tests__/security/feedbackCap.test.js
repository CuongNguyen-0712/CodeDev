import { beforeEach, describe, expect, it, vi } from "vitest";

const svc = { createFeedback: vi.fn() };
vi.mock("@/services/feedback.service", () => ({ feedbackService: svc }));
vi.mock("@/lib/serverAction", () => ({
    runAction: async (handler) => {
        try {
            return { success: true, data: await handler({ userId: null }) };
        } catch (error) {
            return { success: false, status: error.status, message: error.message };
        }
    },
}));

const { sendFeedbackAction } = await import("@/actions/feedback.actions");

describe("sendFeedbackAction length caps (B4-M2)", () => {
    beforeEach(() => svc.createFeedback.mockReset().mockResolvedValue({ id: 1 }));

    it("rejects feedback over 5000 characters", async () => {
        const res = await sendFeedbackAction({ title: "t", feedback: "A".repeat(5001) });
        expect(res).toMatchObject({ success: false, status: 400 });
        expect(svc.createFeedback).not.toHaveBeenCalled();
    });

    it("rejects a title over 255 characters", async () => {
        const res = await sendFeedbackAction({ title: "t".repeat(256), feedback: "ok" });
        expect(res).toMatchObject({ success: false, status: 400 });
        expect(svc.createFeedback).not.toHaveBeenCalled();
    });

    it("accepts feedback at the cap", async () => {
        const res = await sendFeedbackAction({ title: "t".repeat(255), feedback: "A".repeat(5000) });
        expect(res.success).toBe(true);
    });

    it("keeps the empty-field rejection", async () => {
        expect(await sendFeedbackAction({ title: " ", feedback: "x" })).toMatchObject({ success: false, status: 400 });
    });
});

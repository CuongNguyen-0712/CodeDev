import { describe, expect, it } from "vitest";

import { approvedStatus, nextStatus } from "@/lib/blog/status.mjs";

const run = (o) => nextStatus({ trusted: false, appealing: false, appealedAt: null, submit: false, ...o });

describe("nextStatus", () => {
    it("create as draft", () => expect(run({ current: null })).toEqual({ status: "draft", appeal: false, scheduledAt: null }));
    it("create+submit untrusted -> pending", () => expect(run({ current: null, submit: true }).status).toBe("pending"));
    it("create+submit trusted -> published", () => expect(run({ current: null, submit: true, trusted: true }).status).toBe("published"));
    it("draft submit", () => expect(run({ current: "draft", submit: true }).status).toBe("pending"));
    it("rejected submit trusted", () => expect(run({ current: "rejected", submit: true, trusted: true }).status).toBe("published"));
    it("draft save", () => expect(run({ current: "draft" }).status).toBe("draft"));
    it("rejected save -> draft", () => expect(run({ current: "rejected" }).status).toBe("draft"));
    it("pending stays pending", () => expect(run({ current: "pending", submit: true }).status).toBe("pending"));
    it("pending under appeal review -> 409", () => {
        expect(() => run({ current: "pending", appealedAt: new Date() })).toThrow(expect.objectContaining({ status: 409, message: "This post is under review" }));
    });
    it("published stays published", () => expect(run({ current: "published" }).status).toBe("published"));
    it("hidden first appeal -> pending", () => expect(run({ current: "hidden", appealing: true })).toEqual({ status: "pending", appeal: true, scheduledAt: null }));
    it("hidden without appeal -> 403", () => {
        expect(() => run({ current: "hidden" })).toThrow(expect.objectContaining({ status: 403, message: "This post was hidden; you can appeal once" }));
    });
    it("hidden second appeal -> 403", () => {
        expect(() => run({ current: "hidden", appealing: true, appealedAt: new Date() }))
            .toThrow(expect.objectContaining({ status: 403, message: "This post was hidden and its appeal was already used" }));
    });

    describe("schedule and archive", () => {
        const at = new Date(Date.now() + 86400000);
        it("draft + trusted -> scheduled", () => expect(run({ current: "draft", submit: true, trusted: true, scheduleAt: at })).toEqual({ status: "scheduled", appeal: false, scheduledAt: at }));
        it("rejected + untrusted -> pending with scheduledAt", () => expect(run({ current: "rejected", submit: true, scheduleAt: at })).toEqual({ status: "pending", appeal: false, scheduledAt: at }));
        it("scheduled save stays scheduled", () => expect(run({ current: "scheduled" }).status).toBe("scheduled"));
        it("scheduled + new time -> rescheduled", () => {
            const later = new Date(+at + 3600000);
            expect(run({ current: "scheduled", scheduleAt: later })).toEqual({ status: "scheduled", appeal: false, scheduledAt: later });
        });
        it("archived save stays archived", () => expect(run({ current: "archived" }).status).toBe("archived"));
        it("scheduling a published post -> 409", () => expect(() => run({ current: "published", scheduleAt: at })).toThrow(expect.objectContaining({ status: 409 })));
        it("approvedStatus: past -> published, future -> scheduled", () => {
            const now = new Date();
            expect(approvedStatus({ scheduledAt: new Date(now - 1000), now })).toBe("published");
            expect(approvedStatus({ scheduledAt: null, now })).toBe("published");
            expect(approvedStatus({ scheduledAt: new Date(+now + 1000), now })).toBe("scheduled");
        });
    });
});

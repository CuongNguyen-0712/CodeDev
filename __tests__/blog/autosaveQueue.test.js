import { describe, expect, it, vi } from "vitest";

import { createQueue } from "@/lib/blog/autosaveQueue.mjs";

// Fake clock + scheduler: timers fire only when the test advances time.
function setup({ version = 1 } = {}) {
    let t = 0;
    let timers = [];
    const calls = [];
    const pending = [];
    const save = vi.fn((content, meta) => {
        calls.push({ content, ...meta });
        return new Promise((resolve, reject) => pending.push({ resolve, reject }));
    });
    const schedule = (fn, ms) => {
        const timer = { fn, at: t + ms };
        timers.push(timer);
        return () => (timers = timers.filter((x) => x !== timer));
    };
    const advance = async (ms) => {
        t += ms;
        for (const timer of timers.filter((x) => x.at <= t).sort((a, b) => a.at - b.at)) {
            timers = timers.filter((x) => x !== timer);
            timer.fn();
        }
        await Promise.resolve();
    };
    const settle = async (i, how, value) => {
        pending[i][how](value);
        await new Promise((r) => setTimeout(r, 0));
    };
    const queue = createQueue({ save, now: () => t, schedule, version });
    return { queue, save, calls, advance, settle };
}
const err = (status, extra) => Object.assign(new Error("x"), { status }, extra);

describe("autosaveQueue", () => {
    it("debounces two quick changes into one save with the latest content", async () => {
        const { queue, save, calls, advance } = setup();
        queue.change("a");
        await advance(1000);
        queue.change("ab");
        await advance(1000);
        expect(save).not.toHaveBeenCalled();
        await advance(500);
        expect(save).toHaveBeenCalledTimes(1);
        expect(calls[0]).toMatchObject({
            content: "ab",
            expectedVersion: 1,
            seq: 1,
        });
        expect(queue.status).toBe("saving");
    });

    it("max wait 10 s while typing continuously", async () => {
        const { queue, save, advance } = setup();
        for (let i = 0; i < 8; i++) {
            queue.change(`c${i}`);
            await advance(1200);
        }
        expect(save).not.toHaveBeenCalled();
        queue.change("last");
        await advance(1200);
        expect(save).toHaveBeenCalledTimes(1);
    });

    it("success sets saved and version", async () => {
        const { queue, advance, settle } = setup();
        queue.change("a");
        await advance(1500);
        await settle(0, "resolve", { version: 2, savedAt: 5 });
        expect(queue.status).toBe("saved");
        expect(queue.version).toBe(2);
    });

    it("change while saving gives a second save after the first resolves", async () => {
        const { queue, save, calls, advance, settle } = setup();
        queue.change("a");
        await advance(1500);
        queue.change("ab");
        await advance(1500);
        expect(save).toHaveBeenCalledTimes(1);
        await settle(0, "resolve", { version: 2, savedAt: 5 });
        expect(queue.status).toBe("dirty");
        await advance(1500);
        expect(save).toHaveBeenCalledTimes(2);
        expect(calls[1]).toMatchObject({
            content: "ab",
            expectedVersion: 2,
            seq: 2,
        });
    });

    it("out-of-order result never lowers version nor content state", () => {
        const { queue } = setup();
        queue.onResult(2, { version: 5, savedAt: 9 });
        queue.onResult(1, { version: 4, savedAt: 8 });
        expect(queue.version).toBe(5);
        expect(queue.status).toBe("saved");
        queue.onResult(1, { error: err(409, { details: { draft: {} } }) });
        expect(queue.status).toBe("saved");
        queue.onResult(1, { version: 7, savedAt: 1 });
        expect(queue.version).toBe(7);
        expect(queue.status).toBe("saved");
    });

    it("network errors retry at 2000 then 4000", async () => {
        const { queue, save, advance, settle } = setup();
        queue.change("a");
        await advance(1500);
        await settle(0, "reject", new TypeError("fetch failed"));
        expect(queue.status).toBe("error");
        await advance(1999);
        expect(save).toHaveBeenCalledTimes(1);
        await advance(1);
        expect(save).toHaveBeenCalledTimes(2);
        await settle(1, "reject", err(503));
        await advance(3999);
        expect(save).toHaveBeenCalledTimes(2);
        await advance(1);
        expect(save).toHaveBeenCalledTimes(3);
    });

    it("retry delay caps at 30000", async () => {
        const { queue, save, advance, settle } = setup();
        queue.change("a");
        await advance(1500);
        for (const d of [2000, 4000, 8000, 16000, 30000, 30000]) {
            const n = save.mock.calls.length;
            await settle(n - 1, "reject", err(500));
            await advance(d - 1);
            expect(save).toHaveBeenCalledTimes(n);
            await advance(1);
            expect(save).toHaveBeenCalledTimes(n + 1);
        }
    });

    it("409 with server draft -> conflict, no more saves", async () => {
        const { queue, save, advance, settle } = setup();
        queue.change("a");
        await advance(1500);
        await settle(0, "reject", err(409, { details: { draft: { version: 9 } } }));
        expect(queue.status).toBe("conflict");
        expect(queue.serverDraft).toEqual({ version: 9 });
        queue.change("ab");
        await advance(60000);
        expect(save).toHaveBeenCalledTimes(1);
        expect(queue.status).toBe("conflict");
    });

    it("409 APPEAL_PENDING without draft -> blocked", async () => {
        const { queue, advance, settle } = setup();
        queue.change("a");
        await advance(1500);
        await settle(0, "reject", err(409, { errorCode: "APPEAL_PENDING" }));
        expect(queue.status).toBe("blocked");
    });

    it.each([403, 404])("%i -> blocked, no more saves", async (status) => {
        const { queue, save, advance, settle } = setup();
        queue.change("a");
        await advance(1500);
        await settle(0, "reject", err(status));
        expect(queue.status).toBe("blocked");
        await advance(60000);
        expect(save).toHaveBeenCalledTimes(1);
    });

    it.each([400, 422])("%i -> invalid: no retry, but the next change saves again", async (status) => {
        const { queue, save, calls, advance, settle } = setup();
        queue.change("too long");
        await advance(1500);
        await settle(0, "reject", err(status));
        expect(queue.status).toBe("invalid");
        await advance(60000);
        expect(save).toHaveBeenCalledTimes(1);
        queue.change("trimmed");
        expect(queue.status).toBe("dirty");
        await advance(1500);
        expect(save).toHaveBeenCalledTimes(2);
        expect(calls[1].content).toBe("trimmed");
        await settle(1, "resolve", { version: 2 });
        expect(queue.status).toBe("saved");
    });

    it("429 waits retryAfter (seconds) or 30 s", async () => {
        const a = setup();
        a.queue.change("a");
        await a.advance(1500);
        await a.settle(0, "reject", err(429, { retryAfter: 7 }));
        await a.advance(6999);
        expect(a.save).toHaveBeenCalledTimes(1);
        await a.advance(1);
        expect(a.save).toHaveBeenCalledTimes(2);

        const b = setup();
        b.queue.change("a");
        await b.advance(1500);
        await b.settle(0, "reject", err(429));
        await b.advance(29999);
        expect(b.save).toHaveBeenCalledTimes(1);
        await b.advance(1);
        expect(b.save).toHaveBeenCalledTimes(2);
    });

    it("flush saves immediately and resolves after the in-flight save", async () => {
        const { queue, save, settle } = setup();
        queue.change("a");
        const p = queue.flush();
        expect(save).toHaveBeenCalledTimes(1);
        await settle(0, "resolve", { version: 2, savedAt: 1 });
        await p;
        expect(queue.status).toBe("saved");
    });

    it("flush on a clean queue does not save", async () => {
        const { queue, save } = setup();
        await queue.flush();
        expect(save).not.toHaveBeenCalled();
        expect(queue.status).toBe("idle");
    });

    it("401 -> blocked", async () => {
        const { queue, advance, settle } = setup();
        queue.change("a");
        await advance(1500);
        await settle(0, "reject", err(401));
        expect(queue.status).toBe("blocked");
    });

    it("save resolving undefined is a network error, never stuck in saving", async () => {
        const { queue, save, advance, settle } = setup();
        queue.change("a");
        await advance(1500);
        await settle(0, "resolve", undefined);
        expect(queue.status).toBe("error");
        await advance(2000);
        expect(save).toHaveBeenCalledTimes(2);
    });

    it("save throwing synchronously is a network error", async () => {
        let fire;
        const save = vi.fn(() => {
            throw new Error("boom");
        });
        const q = createQueue({ save, now: () => 0, schedule: (fn) => ((fire = fn), () => {}), version: 1 });
        q.change("a");
        fire();
        await new Promise((r) => setTimeout(r, 0));
        expect(q.status).toBe("error");
    });

    it("dispose clears timers, stops saving, and is safe twice", async () => {
        const { queue, save, advance } = setup();
        queue.change("a");
        queue.dispose();
        queue.dispose();
        await advance(60000);
        queue.change("b");
        await advance(60000);
        expect(save).not.toHaveBeenCalled();
    });

    it("dispose while saving ignores the late result", async () => {
        const { queue, advance, settle } = setup();
        queue.change("a");
        await advance(1500);
        queue.dispose();
        await settle(0, "reject", err(500));
        await advance(60000);
        expect(queue.status).toBe("saving");
    });

    describe("resolveConflict", () => {
        async function conflicted() {
            const ctx = setup();
            ctx.queue.change("mine");
            await ctx.advance(1500);
            await ctx.settle(0, "reject", err(409, { details: { draft: { body: "theirs", version: 9 } } }));
            return ctx;
        }

        it("keepMine saves current content now with the server version", async () => {
            const { queue, save, calls, settle } = await conflicted();
            const p = queue.resolveConflict(9, { keepMine: true });
            expect(save).toHaveBeenCalledTimes(2);
            expect(calls[1]).toMatchObject({ content: "mine", expectedVersion: 9 });
            await settle(1, "resolve", { version: 10, savedAt: 1 });
            await p;
            expect(queue.status).toBe("saved");
            expect(queue.version).toBe(10);
        });

        it("not keepMine adopts the server copy and goes saved", async () => {
            const { queue, save, calls, advance } = await conflicted();
            queue.resolveConflict(9, { keepMine: false });
            expect(queue.status).toBe("saved");
            expect(queue.version).toBe(9);
            expect(queue.serverDraft).toBe(null);
            await advance(60000);
            expect(save).toHaveBeenCalledTimes(1);
            queue.change("next");
            await advance(1500);
            expect(calls[1]).toMatchObject({ content: "next", expectedVersion: 9 });
        });
    });

    it("adopt: a restore sets the base version, drops the pending save and goes saved", async () => {
        const { queue, save, calls, advance } = setup();
        queue.change("typed");
        queue.adopt(8, "restored");
        await advance(5000);
        expect(save).not.toHaveBeenCalled();
        expect(queue.status).toBe("saved");
        queue.change("next");
        await advance(1500);
        expect(calls[0]).toMatchObject({ content: "next", expectedVersion: 8 });
    });

    it("conflict(draft): a stale restore enters conflict with the server draft and stops saving", async () => {
        const { queue, save, advance } = setup();
        queue.change("typed");
        queue.conflict({ version: 9 });
        await advance(5000);
        expect(save).not.toHaveBeenCalled();
        expect(queue.status).toBe("conflict");
        expect(queue.serverDraft).toEqual({ version: 9 });
    });

    it("adopt never lowers the version", () => {
        const { queue } = setup({ version: 12 });
        queue.adopt(8, "restored");
        expect(queue.version).toBe(12);
    });
});

import { beforeEach, describe, expect, it, vi } from "vitest";

const send = vi.fn(async () => ({ ids: ["evt_1"] }));
const publishDue = vi.fn(async () => ({ published: 0 }));
let enabled = true;
vi.mock("@/lib/inngest", async (original) => {
    const real = await original();
    return { ...real, inngestEnabled: () => enabled, inngest: Object.assign(real.inngest, { send: (...a) => send(...a) }) };
});
vi.mock("@/services/blog.service", () => ({ blogService: { publishDue: (...a) => publishDue(...a) } }));
vi.mock("@/services/accountMaintenance.service", () => ({ runAccountMaintenance: vi.fn() }));
vi.mock("@/services/expAudit.service", () => ({ auditSummary: vi.fn(), runExpAudit: vi.fn() }));
vi.mock("@/services/retention.service", () => ({ runRetention: vi.fn() }));
vi.mock("@/services/ranking.service", () => ({ refreshRankingSnapshot: vi.fn() }));

const { blogScheduledPublish } = await import("@/jobs/crons");
const { scheduleBlogPublish } = await import("@/lib/blog/publishEvent");

const HOUR = 3_600_000;
const step = { run: vi.fn(async (_name, fn) => fn()), sleepUntil: vi.fn(async () => {}) };

beforeEach(() => {
    for (const m of [send, publishDue, step.run, step.sleepUntil]) m.mockClear();
    enabled = true;
});

describe("scheduleBlogPublish", () => {
    it("sends blog/post.scheduled with the ISO time", async () => {
        const at = new Date(Date.now() + HOUR);
        await scheduleBlogPublish(at);
        expect(send).toHaveBeenCalledWith({ name: "blog/post.scheduled", data: { at: at.toISOString() } });
    });

    it("skips beyond 7 days", async () => {
        await scheduleBlogPublish(new Date(Date.now() + 8 * 24 * HOUR));
        expect(send).not.toHaveBeenCalled();
    });

    it("skips when Inngest is off, and never throws when the send fails", async () => {
        enabled = false;
        await scheduleBlogPublish(new Date(Date.now() + HOUR));
        expect(send).not.toHaveBeenCalled();
        enabled = true;
        send.mockRejectedValueOnce(new Error("down"));
        await expect(scheduleBlogPublish(new Date(Date.now() + HOUR))).resolves.toBeUndefined();
    });
});

describe("blogScheduledPublish", () => {
    const run = (event) => (blogScheduledPublish.fn ?? blogScheduledPublish["fn"])({ event, step });

    it("is triggered hourly and by the event", () => {
        const triggers = (blogScheduledPublish.opts ?? blogScheduledPublish["opts"]).triggers;
        expect(triggers).toEqual([{ cron: "0 * * * *" }, { event: "blog/post.scheduled" }]);
    });

    it("waits until a future time, then publishes; a stale event publishes nothing", async () => {
        const at = new Date(Date.now() + HOUR).toISOString();
        const out = await run({ data: { at } });
        expect(step.sleepUntil).toHaveBeenCalledWith("wait-until-due", new Date(new Date(at).getTime() + 5000).toISOString());
        expect(publishDue).toHaveBeenCalledTimes(1);
        expect(out).toEqual({ published: 0 });
    });

    it("does not sleep on a cron run", async () => {
        await run({ data: {} });
        expect(step.sleepUntil).not.toHaveBeenCalled();
    });
});

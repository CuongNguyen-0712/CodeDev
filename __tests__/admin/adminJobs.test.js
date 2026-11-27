import { describe, expect, it } from "vitest";

import { jobList } from "@/lib/adminJobs";

describe("jobList", () => {
    it("lists every Inngest function with its trigger", () => {
        const jobs = jobList();
        expect(jobs).toContainEqual({ id: "sweeper", kind: "cron", trigger: "0 * * * *" });
        expect(jobs.length).toBeGreaterThan(5);
        for (const job of jobs) {
            expect(["cron", "event"]).toContain(job.kind);
            expect(typeof job.trigger).toBe("string");
        }
    });
});

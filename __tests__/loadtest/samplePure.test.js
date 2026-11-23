import { expect, it } from "vitest";
import { cpuPercent, inngestMode, needsN, parseDockerStats, peakSessions } from "../../scripts/loadtest/samplePure.mjs";

it("computes busy percent across cores", () => {
    const prev = [{ times: { user: 100, nice: 0, sys: 0, idle: 900, irq: 0 } }];
    const cur = [{ times: { user: 150, nice: 0, sys: 0, idle: 950, irq: 0 } }];
    expect(cpuPercent(prev, cur)).toBe(50);
});
it("sums every core and returns 0 when no time passed", () => {
    const t = (user, idle) => ({ times: { user, nice: 0, sys: 0, idle, irq: 0 } });
    expect(cpuPercent([t(0, 0), t(0, 0)], [t(100, 0), t(0, 100)])).toBe(50);
    expect(cpuPercent([t(1, 1)], [t(1, 1)])).toBe(0);
});
it("reads docker stats json", () => {
    const line = '{"Name":"codedev-app-1","CPUPerc":"87.50%","MemUsage":"512MiB / 2GiB"}';
    expect(parseDockerStats(line)).toEqual({ name: "codedev-app-1", cpu: 87.5, memMb: 512 });
});
it("converts GiB and KiB memory units", () => {
    expect(parseDockerStats('{"Name":"a","CPUPerc":"0.00%","MemUsage":"1.5GiB / 4GiB"}').memMb).toBe(1536);
    expect(parseDockerStats('{"Name":"a","CPUPerc":"0.00%","MemUsage":"2048KiB / 4GiB"}').memMb).toBe(2);
});
it("picks the peak VUs each profile needs", () => {
    expect(peakSessions("smoke", {})).toBe(5);
    expect(peakSessions("stress", { maxVus: 400 })).toBe(400);
    expect(peakSessions("soak", { n: 100 })).toBe(70);
    expect(peakSessions("spike", { n: 100 })).toBe(200);
});
it("derives the inngest mode from the env file", () => {
    expect(inngestMode({})).toBe("inline");
    expect(inngestMode({ INNGEST_DEV: "", WORKFLOW_INNGEST_EVENT_KEY: "" })).toBe("inline");
    expect(inngestMode({ INNGEST_DEV: "1" })).toBe("server");
    expect(inngestMode({ WORKFLOW_INNGEST_EVENT_KEY: "k" })).toBe("server");
});
it("requires n only for soak and spike", () => {
    expect(needsN("soak", undefined)).toBe(true);
    expect(needsN("spike", "0")).toBe(true);
    expect(needsN("spike", "50")).toBe(false);
    expect(needsN("smoke", undefined)).toBe(false);
    expect(needsN("stress", undefined)).toBe(false);
});

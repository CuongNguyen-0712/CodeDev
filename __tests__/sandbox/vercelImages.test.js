import { afterEach, expect, it, vi } from "vitest";
import { imageForSandbox } from "@/lib/challenges/vercelRunner";

afterEach(() => vi.unstubAllEnvs());

it("resolves stored shard names and prefers an exact match", () => {
    vi.stubEnv("CODE_RUNNER_IMAGE", "runner:node");
    vi.stubEnv("CODE_RUNNER_IMAGES", '{"sandbox-py":"runner:py","sandbox-py-2":"runner:custom"}');
    expect(imageForSandbox("sandbox-node")).toBe("runner:node");
    expect(imageForSandbox("sandbox-py")).toBe("runner:py");
    expect(imageForSandbox("sandbox-py-1")).toBe("runner:py");
    expect(imageForSandbox("sandbox-py-2")).toBe("runner:custom");
});

it("rejects malformed image configuration before creating a VM", () => {
    for (const invalid of ["{", "null", "[]", '{"sandbox-py":""}']) {
        vi.stubEnv("CODE_RUNNER_IMAGES", invalid);
        expect(() => imageForSandbox("sandbox-py")).toThrow(/CODE_RUNNER_IMAGES/);
    }
});

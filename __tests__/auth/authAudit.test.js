import { it, expect, vi } from "vitest";
import { auditAuth, withAuthAudit } from "@/lib/authAudit";

it("correlates a failure with its response and keeps request secrets out of the log", async () => {
    const log = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
        const response = await withAuthAudit(async () => {
            auditAuth("login.failed", { stage: "postgres", reason: "unavailable", retryable: true,
                password: "private", cookie: "private", idempotencyKey: "private", token: "private" });
            return new Response(null, { status: 503 });
        })();
        const line = log.mock.calls[0][0];
        expect(JSON.parse(line)).toMatchObject({ requestId: response.headers.get("X-Request-Id"),
            stage: "postgres", reason: "unavailable", retryable: true, durationMs: expect.any(Number) });
        expect(line).not.toContain("private");
    } finally {
        log.mockRestore();
    }
});

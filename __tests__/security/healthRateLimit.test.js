import { beforeEach, describe, expect, it, vi } from "vitest";

const checkDatabase = vi.fn(async () => ({ status: "healthy" }));
const healthReport = vi.fn(async () => ({ status: "ok", full: true }));
vi.mock("@/services/health.service", () => ({ checkDatabase, healthReport }));

const { rateLimiters } = await import("@/lib/rateLimit");
const { GET } = await import("@/app/api/health/route");

const blocked = { allowed: false, headers: {}, response: new Response("{}", { status: 429 }) };

describe("GET /api/health rate limit (L11)", () => {
    beforeEach(() => {
        vi.restoreAllMocks();
        checkDatabase.mockClear();
        healthReport.mockClear();
        process.env.HEALTH_TOKEN = "s3cret";
    });

    it("rate limits public callers before touching the database", async () => {
        const spy = vi.spyOn(rateLimiters.api, "limitRequest").mockResolvedValue(blocked);
        const res = await GET(new Request("http://localhost/api/health"));
        expect(res.status).toBe(429);
        expect(spy).toHaveBeenCalledTimes(1);
        expect(checkDatabase).not.toHaveBeenCalled();
    });

    it("lets a Bearer caller through without consuming the limiter", async () => {
        const spy = vi.spyOn(rateLimiters.api, "limitRequest").mockResolvedValue(blocked);
        const res = await GET(new Request("http://localhost/api/health", { headers: { authorization: "Bearer s3cret" } }));
        expect(res.status).toBe(200);
        expect(spy).not.toHaveBeenCalled();
        expect(healthReport).toHaveBeenCalled();
    });
});

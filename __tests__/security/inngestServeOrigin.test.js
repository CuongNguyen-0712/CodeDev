import { afterEach, describe, expect, it, vi } from "vitest";

const serve = vi.fn(() => ({ GET: 1, POST: 1, PUT: 1 }));
vi.mock("inngest/next", () => ({ serve }));
vi.mock("@/jobs", () => ({ functions: [] }));
vi.mock("@/lib/inngest", () => ({ inngest: {} }));

afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
    serve.mockClear();
});

describe("/api/inngest serve options", () => {
    it("passes serveOrigin when INNGEST_SERVE_ORIGIN is set", async () => {
        vi.stubEnv("INNGEST_SERVE_ORIGIN", "https://codedev.example.com");
        await import("@/app/api/inngest/route.js");
        expect(serve.mock.calls[0][0].serveOrigin).toBe("https://codedev.example.com");
    });

    it("leaves serveOrigin out when unset", async () => {
        vi.stubEnv("INNGEST_SERVE_ORIGIN", "");
        await import("@/app/api/inngest/route.js");
        expect("serveOrigin" in serve.mock.calls[0][0]).toBe(false);
    });
});

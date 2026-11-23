import { describe, expect, it, vi } from "vitest";

import { checkEnvironment } from "@/lib/envCheck.mjs";

const production = {
    APP_ENV: "production",
    DATABASE_URL: "postgres://db.example.com/codedev",
    NEXTAUTH_SECRET: "x",
    REFRESH_TOKEN_HASH_SECRET: "x",
    NEXTAUTH_URL: "https://codedev.example.com",
    STORAGE_PROVIDER: "s3",
    AWS_ENDPOINT_URL_S3: "https://s3.example.com",
    AWS_ACCESS_KEY_ID: "x",
    AWS_SECRET_ACCESS_KEY: "x",
};

describe("Inngest settings in the start-up check", () => {
    it("uses the workflow keys for event submission and request verification", async () => {
        vi.stubEnv("WORKFLOW_INNGEST_EVENT_KEY", "test-event");
        vi.stubEnv("WORKFLOW_INNGEST_SIGNING_KEY", "test-signing");
        try {
            const { inngest, inngestEnabled } = await import("@/lib/inngest");
            expect(inngestEnabled()).toBe(true);
            expect(inngest.eventKey).toBe("test-event");
            expect(inngest.signingKey).toBe("test-signing");
        } finally {
            vi.unstubAllEnvs();
        }
    });

    it("refuses INNGEST_DEV in production: it turns off request signing", () => {
        const { fatal } = checkEnvironment({ ...production, INNGEST_DEV: "1", WORKFLOW_INNGEST_EVENT_KEY: "k", WORKFLOW_INNGEST_SIGNING_KEY: "s" });
        expect(fatal.some((m) => m.includes("INNGEST_DEV"))).toBe(true);
        expect(checkEnvironment({ ...production, INNGEST_DEV: "0" }).fatal.some((m) => m.includes("INNGEST_DEV"))).toBe(false);
    });

    it("reports an event key without a signing key, and warns when Inngest is not configured", () => {
        expect(checkEnvironment({ ...production, WORKFLOW_INNGEST_EVENT_KEY: "k" }).errors.some((m) => m.includes("WORKFLOW_INNGEST_SIGNING_KEY"))).toBe(true);
        expect(checkEnvironment(production).warnings.some((m) => m.includes("WORKFLOW_INNGEST_EVENT_KEY"))).toBe(true);
        const ok = checkEnvironment({ ...production, WORKFLOW_INNGEST_EVENT_KEY: "k", WORKFLOW_INNGEST_SIGNING_KEY: "s" });
        expect([...ok.fatal, ...ok.errors, ...ok.warnings].some((m) => m.includes("INNGEST"))).toBe(false);
    });

    it("allows INNGEST_DEV in development", () => {
        expect(checkEnvironment({ APP_ENV: "development", INNGEST_DEV: "1" }).fatal.some((m) => m.includes("INNGEST"))).toBe(false);
    });
});

describe("performance settings in the start-up check", () => {
    it("warns in production when the health token or the Sanity webhook secret is missing", () => {
        const names = (env) => checkEnvironment(env).warnings.join(" | ");
        expect(names(production)).toContain("HEALTH_TOKEN");
        expect(names(production)).toContain("SANITY_WEBHOOK_SECRET");
        const set = names({ ...production, HEALTH_TOKEN: "t", SANITY_WEBHOOK_SECRET: "s" });
        expect(set).not.toContain("HEALTH_TOKEN");
        expect(set).not.toContain("SANITY_WEBHOOK_SECRET");
        expect(names({ ...production, CRON_SECRET: "c" })).not.toContain("HEALTH_TOKEN");
    });
});

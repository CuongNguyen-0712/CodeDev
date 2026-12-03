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
        const ok = checkEnvironment({ ...production, WORKFLOW_INNGEST_EVENT_KEY: "k", WORKFLOW_INNGEST_SIGNING_KEY: "s", INNGEST_SERVE_ORIGIN: "https://codedev.example.com" });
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
        const set = names({ ...production, HEALTH_TOKEN: "t".repeat(32), SANITY_WEBHOOK_SECRET: "s" });
        expect(set).not.toContain("HEALTH_TOKEN");
        expect(set).not.toContain("SANITY_WEBHOOK_SECRET");
        expect(names({ ...production, CRON_SECRET: "c".repeat(32) })).not.toContain("HEALTH_TOKEN");
        // B3-N3: a set but short token is still flagged.
        expect(names({ ...production, HEALTH_TOKEN: "t" })).toContain("HEALTH_TOKEN is shorter than 32");
    });
});

describe("payment settings in the start-up check", () => {
    const inngest = { WORKFLOW_INNGEST_EVENT_KEY: "k", WORKFLOW_INNGEST_SIGNING_KEY: "s" };
    const payos = { PAYOS_CLIENT_ID: "a", PAYOS_API_KEY: "b", PAYOS_CHECKSUM_KEY: "c" };
    const base = { ...production, ...inngest, PAYMENT_PROVIDER: "payos", ...payos };
    const messages = (env) => checkEnvironment(env);
    const text = (list) => list.join(" | ");

    it("deployed: a valid vietqr-only setup is clean", () => {
        const r = messages(base);
        expect(text([...r.fatal, ...r.errors])).not.toMatch(/PAYMENT|PAYOS|STRIPE|Payments/);
    });

    it("deployed: unknown PAYMENT_METHODS value, vietqr+payos without keys, card without a working stripe, production with a _test_ key, payments without Inngest are errors", () => {
        expect(text(messages({ ...base, PAYMENT_METHODS: "vietqr,paypal" }).errors)).toContain("PAYMENT_METHODS");
        const noKeys = messages({ ...production, ...inngest, PAYMENT_PROVIDER: "payos", PAYOS_CLIENT_ID: "a" }).errors;
        expect(text(noKeys)).toContain("PAYOS_API_KEY / PAYOS_CHECKSUM_KEY");
        expect(text(noKeys)).not.toContain("a / ");
        expect(text(messages({ ...base, PAYMENT_METHODS: "vietqr,card" }).errors)).toContain("card is in PAYMENT_METHODS");
        const testKey = messages({ ...base, PAYMENT_METHODS: "vietqr,card", STRIPE_SECRET_KEY: "sk_test_x", STRIPE_WEBHOOK_SECRET: "whsec_x" }).errors;
        expect(text(testKey)).toContain("test key in production");
        expect(text(testKey)).toContain("card is in PAYMENT_METHODS");
        expect(text(messages({ ...production, PAYMENT_PROVIDER: "payos", ...payos }).errors)).toContain("Payments need Inngest");
        expect(text(messages({ ...production, PAYMENT_METHODS: "card", STRIPE_SECRET_KEY: "sk_live_x", STRIPE_WEBHOOK_SECRET: "whsec_x" }).errors)).toContain("Payments need Inngest");
        const live = messages({ ...base, PAYMENT_METHODS: "vietqr,card", STRIPE_SECRET_KEY: "rk_live_x", STRIPE_WEBHOOK_SECRET: "whsec_x" });
        expect(text([...live.fatal, ...live.errors])).not.toMatch(/STRIPE|card is in/);
    });

    it("deployed with card: a missing or other-mode publishable key is a warning that names the variable, never a value", () => {
        const card = { ...base, PAYMENT_METHODS: "vietqr,card", STRIPE_SECRET_KEY: "rk_live_x", STRIPE_WEBHOOK_SECRET: "whsec_x" };
        expect(text(messages(card).warnings)).toContain("NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY is missing");
        const wrong = messages({ ...card, NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY: "pk_test_SECRETVALUE" });
        expect(text(wrong.warnings)).toContain("different modes");
        expect(text([...wrong.fatal, ...wrong.errors, ...wrong.warnings])).not.toContain("SECRETVALUE");
        const ok = messages({ ...card, NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY: "pk_live_x" });
        expect(text(ok.warnings)).not.toContain("STRIPE_PUBLISHABLE");
        expect(text(messages(base).warnings)).not.toContain("STRIPE_PUBLISHABLE");
    });

    it("a stripe key without webhook secret while card is off is only a warning", () => {
        const r = messages({ ...base, STRIPE_SECRET_KEY: "rk_live_x" });
        expect(text(r.warnings)).toContain("card payments off");
        expect(text([...r.fatal, ...r.errors])).not.toMatch(/STRIPE|card/);
    });

    it("a _live_ key outside production is fatal, and no secret value is ever printed", () => {
        const r = messages({ ...base, APP_ENV: "staging", STRIPE_SECRET_KEY: "sk_live_SECRETVALUE" });
        expect(text(r.fatal)).toContain("live key outside production");
        expect(JSON.stringify(r)).not.toContain("SECRETVALUE");
    });
});

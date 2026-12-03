import { describe, expect, it } from "vitest";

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
const good = {
    ...production,
    AUTH_ACCEPT_LEGACY_JWT: "false",
    AUTH_JWT_ISSUER: "codedev-prod",
    AUTH_JWT_AUDIENCE: "codedev-prod-web",
    INNGEST_SERVE_ORIGIN: "https://codedev.example.com",
};
const warn = (env, name) => checkEnvironment(env).warnings.filter((m) => m.includes(name));

describe("REFRESH_TOKEN_RECOVERY_KEY format", () => {
    const keyErrors = (value) => checkEnvironment({ ...good, REFRESH_TOKEN_RECOVERY_KEY: value }).errors.filter((m) => m.includes("REFRESH_TOKEN_RECOVERY_KEY"));

    it("is an error when it does not decode to 32 bytes: every refresh would fail with 503", () => {
        expect(keyErrors("a".repeat(64))[0]).toContain("32 bytes");
        expect(keyErrors("not-a-key")).toHaveLength(1);
    });

    it("accepts a 32-byte base64 key", () => {
        expect(keyErrors(Buffer.alloc(32, 7).toString("base64"))).toEqual([]);
    });
});

describe("production config warnings", () => {
    it("good config raises none of them", () => {
        for (const n of ["AUTH_ACCEPT_LEGACY_JWT", "AUTH_JWT_ISSUER", "PAYMENT_MOCK_WEBHOOK_SECRET", "INNGEST_SERVE_ORIGIN"]) expect(warn(good, n)).toEqual([]);
    });

    it("warns when legacy JWTs are still accepted", () => {
        expect(warn({ ...good, AUTH_ACCEPT_LEGACY_JWT: undefined }, "AUTH_ACCEPT_LEGACY_JWT")).toHaveLength(1);
        expect(warn({ ...good, AUTH_ACCEPT_LEGACY_JWT: "true" }, "AUTH_ACCEPT_LEGACY_JWT")[0]).toContain("iss/aud");
    });

    it("warns on default or unset issuer / audience", () => {
        expect(warn({ ...good, AUTH_JWT_ISSUER: "codedev" }, "AUTH_JWT_ISSUER")[0]).toContain("shared across environments");
        expect(warn({ ...good, AUTH_JWT_ISSUER: undefined }, "AUTH_JWT_ISSUER")).toHaveLength(1);
        expect(warn({ ...good, AUTH_JWT_AUDIENCE: "codedev-web" }, "AUTH_JWT_AUDIENCE")).toHaveLength(1);
        expect(warn({ ...good, AUTH_JWT_AUDIENCE: undefined }, "AUTH_JWT_AUDIENCE")).toHaveLength(1);
    });

    it("warns when the mock payment webhook secret is set", () => {
        expect(warn({ ...good, PAYMENT_MOCK_WEBHOOK_SECRET: "s" }, "PAYMENT_MOCK_WEBHOOK_SECRET")).toHaveLength(1);
    });

    it("warns when INNGEST_SERVE_ORIGIN is unset off Vercel only", () => {
        expect(warn({ ...good, INNGEST_SERVE_ORIGIN: undefined }, "INNGEST_SERVE_ORIGIN")).toHaveLength(1);
        expect(warn({ ...good, INNGEST_SERVE_ORIGIN: undefined, VERCEL: "1" }, "INNGEST_SERVE_ORIGIN")).toEqual([]);
    });

    it("warnings never become fatal", () => {
        expect(checkEnvironment({ ...production, PAYMENT_MOCK_WEBHOOK_SECRET: "s" }).fatal.some((m) => /AUTH_|PAYMENT_MOCK|INNGEST_SERVE/.test(m))).toBe(false);
    });

    it("non-production raises none of them", () => {
        const dev = { DATABASE_URL: "postgres://localhost/x", APP_ENV: "development", PAYMENT_MOCK_WEBHOOK_SECRET: "s" };
        for (const n of ["AUTH_ACCEPT_LEGACY_JWT", "AUTH_JWT_ISSUER", "PAYMENT_MOCK_WEBHOOK_SECRET", "INNGEST_SERVE_ORIGIN"]) expect(warn(dev, n)).toEqual([]);
    });
});

describe("staging config warnings", () => {
    const staging = { ...good, APP_ENV: "staging" };
    it("warns on default or unset issuer / audience", () => {
        expect(warn({ ...staging, AUTH_JWT_ISSUER: "codedev" }, "AUTH_JWT_ISSUER")).toHaveLength(1);
        expect(warn({ ...staging, AUTH_JWT_AUDIENCE: undefined }, "AUTH_JWT_AUDIENCE")).toHaveLength(1);
        expect(warn(staging, "AUTH_JWT_")).toEqual([]);
    });
    it("does not raise the production-only warnings", () => {
        const w = checkEnvironment({ ...staging, AUTH_ACCEPT_LEGACY_JWT: undefined, PAYMENT_MOCK_WEBHOOK_SECRET: "s", INNGEST_SERVE_ORIGIN: undefined }).warnings;
        expect(w.some((m) => /AUTH_ACCEPT_LEGACY_JWT|PAYMENT_MOCK|INNGEST_SERVE/.test(m))).toBe(false);
    });
});

describe("production secret strength and client IP source", () => {
    const strong = "s".repeat(32);
    const ok = { ...good, CLIENT_IP_HEADER: "x-real-ip" };

    it("warns on a CRON_SECRET, AUTH_CRON_SECRET or HEALTH_TOKEN shorter than 32 characters", () => {
        for (const name of ["CRON_SECRET", "AUTH_CRON_SECRET", "HEALTH_TOKEN"]) {
            expect(warn({ ...ok, [name]: "short" }, name)).toHaveLength(1);
            expect(warn({ ...ok, [name]: strong }, `${name} is shorter`)).toEqual([]);
        }
    });

    it("warns when neither VERCEL nor CLIENT_IP_HEADER is set", () => {
        expect(warn(good, "CLIENT_IP_HEADER")).toHaveLength(1);
        expect(warn({ ...good, VERCEL: "1" }, "CLIENT_IP_HEADER")).toEqual([]);
        expect(warn(ok, "CLIENT_IP_HEADER")).toEqual([]);
    });
});

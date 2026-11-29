import { describe, expect, it } from "vitest";

import { checkEnvironment } from "@/lib/envCheck.mjs";

const production = {
    APP_ENV: "production",
    DATABASE_URL: "postgres://db.example.com/codedev",
    NEXTAUTH_SECRET: "x",
    REFRESH_TOKEN_HASH_SECRET: "x",
    NEXTAUTH_URL: "https://codedev.example.com",
    PAYOS_CLIENT_ID: "x", PAYOS_API_KEY: "x", PAYOS_CHECKSUM_KEY: "x",
};
const providerError = (env) => checkEnvironment({ ...production, ...env }).errors.some((m) => m.includes("PAYMENT_PROVIDER must be exactly payos"));

describe("PAYMENT_PROVIDER in the production start-up check", () => {
    it("reports a list or a missing value when vietqr is on", () => {
        expect(providerError({ PAYMENT_METHODS: "vietqr,card", PAYMENT_PROVIDER: "payos,stripe" })).toBe(true);
        expect(providerError({ PAYMENT_METHODS: "vietqr" })).toBe(true);
        expect(providerError({ PAYMENT_METHODS: "vietqr,card", PAYMENT_PROVIDER: " PayOS " })).toBe(false);
    });

    it("does not care when vietqr is off", () => {
        expect(providerError({ PAYMENT_METHODS: "card", PAYMENT_PROVIDER: "stripe" })).toBe(false);
    });
});

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { getWebhookProvider } from "@/services/payments";

const KEYS = ["PAYMENT_MOCK_WEBHOOK_SECRET", "APP_ENV", "VERCEL_ENV"];
const original = {};

beforeEach(() => {
    for (const k of KEYS) original[k] = process.env[k];
    Object.assign(process.env, { PAYMENT_MOCK_WEBHOOK_SECRET: "m".repeat(20), APP_ENV: "development" });
    delete process.env.VERCEL_ENV;
});
afterEach(() => {
    for (const k of KEYS) {
        if (original[k] === undefined) delete process.env[k];
        else process.env[k] = original[k];
    }
});

describe("mock payment provider is off on Vercel preview and production", () => {
    it("enabled locally", () => {
        expect(getWebhookProvider("mock")).not.toBeNull();
    });
    it.each(["preview", "production"])("disabled when VERCEL_ENV=%s", (v) => {
        process.env.VERCEL_ENV = v;
        expect(getWebhookProvider("mock")).toBeNull();
    });
    it("enabled on a Vercel preview that is the staging environment (APP_ENV=staging)", () => {
        Object.assign(process.env, { VERCEL_ENV: "preview", APP_ENV: "staging" });
        expect(getWebhookProvider("mock")).not.toBeNull();
    });
    it("still disabled for APP_ENV=staging on VERCEL_ENV=production", () => {
        Object.assign(process.env, { VERCEL_ENV: "production", APP_ENV: "staging" });
        expect(getWebhookProvider("mock")).toBeNull();
    });
    it("still enabled for VERCEL_ENV=development", () => {
        process.env.VERCEL_ENV = "development";
        expect(getWebhookProvider("mock")).not.toBeNull();
    });
});

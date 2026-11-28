import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { STRIPE_MIN_AMOUNT_VND, stripeProvider, toStripeForm } from "@/services/payments/stripe";
import { computeSignature, signatureHeader, verifySignatureHeader } from "@/services/payments/signature";
import { getWebhookProvider } from "@/services/payments";

const SECRET = "whsec_test_secret_for_tests";
const ENV = { STRIPE_SECRET_KEY: "sk_test_abc", STRIPE_WEBHOOK_SECRET: SECRET, APP_ENV: "development", NEXTAUTH_URL: "https://app.test/" };
const ORDER_ID = "ord_" + "a".repeat(32);
const PAYMENT_ID = "pay_0123456789abcdef0123456789abcdef";
const PAY = { orderId: ORDER_ID, paymentId: PAYMENT_ID, amountMinor: 50000, currency: "VND", courseTitle: "Redis" };
const original = {};

const reply = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body });
const fetchMock = (...replies) => {
    const fn = vi.fn();
    for (const r of replies) fn.mockResolvedValueOnce(r);
    vi.stubGlobal("fetch", fn);
    return fn;
};
const event = (type, object, id = "evt_1") => JSON.stringify({ id, type, data: { object } });
const signed = (raw, secret = SECRET) => new Headers({ "stripe-signature": signatureHeader(secret, raw) });
const parse = (raw, headers = signed(raw)) => stripeProvider.parseWebhook(raw, headers);
const statusOf = async (promise) => {
    try {
        await promise;
    } catch (e) {
        return e.status;
    }
    return null;
};
const INTENT = { id: "pi_1", status: "succeeded", amount: 50000, amount_received: 50000, currency: "vnd", metadata: { orderId: ORDER_ID, paymentId: PAYMENT_ID } };

beforeEach(() => {
    for (const k of Object.keys(ENV)) original[k] = process.env[k];
    Object.assign(process.env, ENV);
});
afterEach(() => {
    for (const k of Object.keys(ENV)) {
        if (original[k] === undefined) delete process.env[k];
        else process.env[k] = original[k];
    }
    vi.unstubAllGlobals();
});

describe("verifySignatureHeader with several v1 entries", () => {
    const raw = '{"a":1}';
    const t = Math.floor(Date.now() / 1000);
    const good = computeSignature(SECRET, t, raw);
    const bad = "0".repeat(64);

    it("accepts a header with two v1 entries when one matches, rejects when none matches", () => {
        expect(verifySignatureHeader(SECRET, raw, `t=${t},v1=${bad},v1=${good},v0=${bad}`)).toBe(true);
        expect(verifySignatureHeader(SECRET, raw, `t=${t},v1=${good},v1=${bad}`)).toBe(true);
        expect(verifySignatureHeader(SECRET, raw, `t=${t},v1=${bad},v1=${"1".repeat(64)}`)).toBe(false);
        expect(verifySignatureHeader(SECRET, raw, `t=${t},v0=${good}`)).toBe(false);
    });
    it("still rejects a timestamp older than 300 s", () => {
        const old = t - 301;
        expect(verifySignatureHeader(SECRET, raw, `t=${old},v1=${computeSignature(SECRET, old, raw)}`)).toBe(false);
    });
});

describe("toStripeForm", () => {
    it("encodes nested form fields", () => {
        expect(toStripeForm({ a: 1, line_items: [{ price_data: { currency: "vnd" } }], m: { k: "x y" }, skip: undefined, nul: null }))
            .toBe("a=1&line_items[0][price_data][currency]=vnd&m[k]=x%20y");
    });
});

describe("Stripe isEnabled", () => {
    it("needs a key matching the environment and STRIPE_WEBHOOK_SECRET", () => {
        expect(stripeProvider.isEnabled()).toBe(true);
        process.env.STRIPE_SECRET_KEY = "rk_test_abc";
        expect(stripeProvider.isEnabled()).toBe(true);
        process.env.STRIPE_SECRET_KEY = "sk_live_abc";
        expect(stripeProvider.isEnabled()).toBe(false);
        process.env.APP_ENV = "production";
        expect(stripeProvider.isEnabled()).toBe(true);
        process.env.STRIPE_SECRET_KEY = "rk_live_abc";
        expect(stripeProvider.isEnabled()).toBe(true);
        process.env.STRIPE_SECRET_KEY = "sk_test_abc";
        expect(stripeProvider.isEnabled()).toBe(false);
        process.env.APP_ENV = "development";
        process.env.STRIPE_SECRET_KEY = "sk_test_abc";
        delete process.env.STRIPE_WEBHOOK_SECRET;
        expect(stripeProvider.isEnabled()).toBe(false);
    });
    it("is registered for webhooks only while enabled", () => {
        expect(getWebhookProvider("stripe")).toBe(stripeProvider);
        delete process.env.STRIPE_WEBHOOK_SECRET;
        expect(getWebhookProvider("stripe")).toBeNull();
    });
    it("exports the minimum amount", () => {
        expect(STRIPE_MIN_AMOUNT_VND).toBe(15000);
    });
});

describe("Stripe createCheckout", () => {
    const CREATED = { id: "pi_1", client_secret: "pi_1_secret_x", status: "requires_payment_method" };

    it("creates a PaymentIntent", async () => {
        const fetch = fetchMock(reply(200, CREATED));
        const out = await stripeProvider.createCheckout(PAY);
        expect(out).toEqual({ providerRef: "pi_1", checkoutUrl: null, clientSecret: "pi_1_secret_x", status: "requires_payment_method" });
        const [url, init] = fetch.mock.calls[0];
        expect(url).toBe("https://api.stripe.com/v1/payment_intents");
        expect(init.method).toBe("POST");
        expect(init.headers.Authorization).toBe("Bearer sk_test_abc");
        expect(init.headers["Content-Type"]).toBe("application/x-www-form-urlencoded");
        expect(init.headers["Idempotency-Key"]).toBe(`checkout:${PAYMENT_ID}`);
        expect(init.signal).toBeInstanceOf(AbortSignal);
        const form = new URLSearchParams(init.body);
        expect(form.get("amount")).toBe("50000");
        expect(form.get("currency")).toBe("vnd");
        expect(form.get("automatic_payment_methods[enabled]")).toBe("true");
        expect(form.get("automatic_payment_methods[allow_redirects]")).toBe("never");
        expect(form.has("payment_method_types[0]")).toBe(false);
        expect(form.get("description")).toBe("Redis");
        expect(form.get("metadata[paymentId]")).toBe(PAYMENT_ID);
        expect(form.get("metadata[orderId]")).toBe(ORDER_ID);
        expect(form.has("expires_at")).toBe(false);
    });
    it("falls back to a default description", async () => {
        const fetch = fetchMock(reply(200, CREATED));
        await stripeProvider.createCheckout({ ...PAY, courseTitle: undefined });
        expect(new URLSearchParams(fetch.mock.calls[0][1].body).get("description")).toBe("CodeDev course");
    });
    it("throws on a 4xx/5xx/timeout and on a 200 without id or client_secret", async () => {
        fetchMock(reply(402, { error: {} }));
        await expect(stripeProvider.createCheckout(PAY)).rejects.toThrow();
        fetchMock(reply(500, {}));
        await expect(stripeProvider.createCheckout(PAY)).rejects.toThrow();
        vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new DOMException("timeout", "TimeoutError")));
        await expect(stripeProvider.createCheckout(PAY)).rejects.toThrow();
        fetchMock(reply(200, { id: "pi_1", status: "requires_payment_method" }));
        await expect(stripeProvider.createCheckout(PAY)).rejects.toThrow();
        fetchMock(reply(200, { ...CREATED, client_secret: 5 }));
        await expect(stripeProvider.createCheckout(PAY)).rejects.toThrow();
        fetchMock(reply(200, { ...CREATED, id: "" }));
        await expect(stripeProvider.createCheckout(PAY)).rejects.toThrow();
    });
});

describe("Stripe parseWebhook: payment intents", () => {
    it("maps payment_intent.succeeded to payment.succeeded", async () => {
        expect(await parse(event("payment_intent.succeeded", INTENT))).toEqual({
            eventId: "evt_1", type: "payment.succeeded", providerRef: "pi_1", paymentId: PAYMENT_ID, amountMinor: 50000, currency: "VND",
        });
    });
    it("returns null for payment_intent.payment_failed and logs the ids", async () => {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => { });
        expect(await parse(event("payment_intent.payment_failed", { ...INTENT, status: "requires_payment_method" }))).toBeNull();
        expect(warn).toHaveBeenCalledTimes(1);
        expect(warn).toHaveBeenCalledWith(expect.stringContaining("pi_1"));
        warn.mockRestore();
    });
    it("maps payment_intent.canceled to payment.cancelled", async () => {
        expect(await parse(event("payment_intent.canceled", { ...INTENT, status: "canceled", amount_received: 0 }))).toEqual({
            eventId: "evt_1", type: "payment.cancelled", providerRef: "pi_1", paymentId: PAYMENT_ID, amountMinor: null, currency: null,
        });
    });
    it("returns null with an ids-only warning for a PaymentIntent without metadata.paymentId", async () => {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => { });
        for (const metadata of [undefined, {}, { paymentId: "" }]) {
            expect(await parse(event("payment_intent.succeeded", { ...INTENT, metadata }))).toBeNull();
        }
        expect(warn).toHaveBeenCalledTimes(3);
        expect(warn).toHaveBeenCalledWith(expect.stringContaining("pi_1"));
        warn.mockRestore();
    });
    it("answers 400 when id, amount_received or currency have the wrong type", async () => {
        for (const bad of [{ ...INTENT, id: "" }, { ...INTENT, id: 5 }, { ...INTENT, amount_received: "50000" }, { ...INTENT, amount_received: 1.5 }, { ...INTENT, currency: 5 }]) {
            expect(await statusOf(parse(event("payment_intent.succeeded", bad)))).toBe(400);
        }
        expect(await statusOf(parse(event("payment_intent.canceled", { ...INTENT, id: 5 })))).toBe(400);
    });
    it("returns null for checkout.session.* events (no longer subscribed)", async () => {
        const fetch = fetchMock();
        for (const type of ["checkout.session.completed", "checkout.session.async_payment_succeeded", "checkout.session.async_payment_failed", "checkout.session.expired"]) {
            expect(await parse(event(type, { id: "cs_1", client_reference_id: PAYMENT_ID, payment_status: "paid", amount_total: 50000, currency: "vnd" }))).toBeNull();
        }
        expect(fetch).not.toHaveBeenCalled();
    });
});

describe("Stripe parseWebhook: charge and dispute", () => {
    const CHARGE = { id: "ch_1", payment_intent: "pi_1", refunded: true };

    it("maps a full charge.refunded to payment.refunded with providerRef null and paymentId from the PaymentIntent", async () => {
        const fetch = fetchMock(reply(200, { id: "pi_1", metadata: { paymentId: PAYMENT_ID } }));
        expect(await parse(event("charge.refunded", CHARGE))).toEqual({
            eventId: "evt_1", type: "payment.refunded", providerRef: null, paymentId: PAYMENT_ID, amountMinor: null, currency: null,
        });
        const [url, init] = fetch.mock.calls[0];
        expect(url).toBe("https://api.stripe.com/v1/payment_intents/pi_1");
        expect(init.headers.Authorization).toBe("Bearer sk_test_abc");
    });
    it("returns null for a partial refund", async () => {
        const fetch = fetchMock();
        expect(await parse(event("charge.refunded", { ...CHARGE, refunded: false }))).toBeNull();
        expect(fetch).not.toHaveBeenCalled();
    });
    it("maps charge.dispute.created to payment.disputed", async () => {
        fetchMock(reply(200, { id: "pi_1", metadata: { paymentId: PAYMENT_ID } }));
        const out = await parse(event("charge.dispute.created", { id: "dp_1", payment_intent: "pi_1" }));
        expect(out).toMatchObject({ type: "payment.disputed", providerRef: null, paymentId: PAYMENT_ID });
    });
    it("returns null when the PaymentIntent is not ours (no metadata.paymentId)", async () => {
        fetchMock(reply(200, { id: "pi_1", metadata: {} }));
        expect(await parse(event("charge.refunded", CHARGE))).toBeNull();
    });
    it("throws a 503 ApiError when the PaymentIntent lookup fails", async () => {
        fetchMock(reply(403, {}));
        expect(await statusOf(parse(event("charge.refunded", CHARGE)))).toBe(503);
        vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("network")));
        expect(await statusOf(parse(event("charge.dispute.created", { payment_intent: "pi_1" })))).toBe(503);
    });
    it("returns null with a warning when the charge has no payment_intent (not ours)", async () => {
        const fetch = fetchMock();
        const warn = vi.spyOn(console, "warn").mockImplementation(() => { });
        for (const bad of [{ refunded: true }, { refunded: true, payment_intent: null }]) {
            expect(await parse(event("charge.refunded", bad))).toBeNull();
        }
        expect(await parse(event("charge.dispute.created", { id: "dp_1" }))).toBeNull();
        expect(warn).toHaveBeenCalledTimes(3);
        warn.mockRestore();
        expect(fetch).not.toHaveBeenCalled();
    });
    it("answers 400 when payment_intent is not a string id", async () => {
        const fetch = fetchMock();
        for (const bad of [{ refunded: true, payment_intent: "" }, { refunded: true, payment_intent: { id: "pi_1" } }]) {
            expect(await statusOf(parse(event("charge.refunded", bad)))).toBe(400);
        }
        expect(fetch).not.toHaveBeenCalled();
    });
});

describe("Stripe parseWebhook: refund.failed", () => {
    it("returns null and logs one ids-only warning", async () => {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => { });
        expect(await parse(event("refund.failed", { id: "re_1", payment_intent: "pi_1", amount: 50000 }))).toBeNull();
        expect(warn).toHaveBeenCalledTimes(1);
        expect(warn).toHaveBeenCalledWith("[payments] stripe refund.failed re_1 pi pi_1");
        warn.mockRestore();
    });
    it("answers 400 when the ids are not strings", async () => {
        for (const bad of [{ id: 5, payment_intent: "pi_1" }, { id: "re_1" }, { id: "re_1", payment_intent: {} }]) {
            expect(await statusOf(parse(event("refund.failed", bad)))).toBe(400);
        }
    });
});

describe("Stripe parseWebhook: validation", () => {
    it("returns null for any other event type", async () => {
        expect(await parse(event("customer.created", { id: "cus_1" }))).toBeNull();
    });
    it("answers 400 or 401 for a body without data.object or with a wrong signature", async () => {
        const noObject = JSON.stringify({ id: "evt_1", type: "payment_intent.succeeded", data: {} });
        expect(await statusOf(parse(noObject))).toBe(400);
        for (const raw of ["not json", "null", "[]", JSON.stringify({ id: "evt_1" }), JSON.stringify({ id: "evt_1", type: 5, data: { object: {} } }), JSON.stringify({ id: "evt_1", type: "x", data: { object: [] } })]) {
            expect(await statusOf(parse(raw))).toBe(400);
        }
        const raw = event("payment_intent.succeeded", INTENT);
        expect(await statusOf(parse(raw, signed(raw, "other-secret")))).toBe(401);
        expect(await statusOf(parse(raw, new Headers()))).toBe(401);
        expect(await statusOf(parse(raw + " ", signed(raw)))).toBe(401);
    });
    it("verifies the signature before looking at the body", async () => {
        expect(await statusOf(parse("not json", new Headers()))).toBe(401);
    });
    it("answers 400 for a missing or malformed event id", async () => {
        for (const id of [undefined, "", "evt bad", "e".repeat(201), 5]) {
            const raw = JSON.stringify({ id, type: "payment_intent.succeeded", data: { object: INTENT } });
            expect(await statusOf(parse(raw))).toBe(400);
        }
    });
});

describe("Stripe fetchStatus", () => {
    it("maps PaymentIntent status", async () => {
        const status = async (body) => {
            const fetch = fetchMock(reply(200, body));
            const out = await stripeProvider.fetchStatus("pi_1");
            expect(fetch.mock.calls[0][0]).toBe("https://api.stripe.com/v1/payment_intents/pi_1");
            return out;
        };
        expect(await status({ status: "succeeded", amount_received: 50000 })).toEqual({ state: "paid", amountPaid: 50000 });
        expect(await status({ status: "succeeded" })).toEqual({ state: "paid", amountPaid: 0 });
        expect(await status({ status: "canceled", amount_received: 0 })).toEqual({ state: "closed", amountPaid: 0 });
        for (const body of [{ status: "requires_payment_method" }, { status: "processing" }, { status: "requires_action" }, { status: "weird" }, {}]) {
            expect(await status(body)).toEqual({ state: "pending", amountPaid: 0 });
        }
    });
    it("throws on an HTTP error", async () => {
        fetchMock(reply(404, {}));
        await expect(stripeProvider.fetchStatus("pi_x")).rejects.toThrow();
    });
});

describe("Stripe retrieve", () => {
    it("GETs the PaymentIntent and returns its client secret and status", async () => {
        const fetch = fetchMock(reply(200, { id: "pi_1", client_secret: "pi_1_secret_x", status: "requires_payment_method" }));
        expect(await stripeProvider.retrieve("pi_1")).toEqual({ clientSecret: "pi_1_secret_x", status: "requires_payment_method" });
        expect(fetch.mock.calls[0][0]).toBe("https://api.stripe.com/v1/payment_intents/pi_1");
        expect(fetch.mock.calls[0][1].method).toBeUndefined();
    });
    it("throws on a missing or non-string secret or status, and on an HTTP error", async () => {
        for (const body of [{ status: "succeeded" }, { client_secret: "s" }, { client_secret: 5, status: "x" }, { client_secret: "s", status: 5 }]) {
            fetchMock(reply(200, body));
            await expect(stripeProvider.retrieve("pi_1")).rejects.toThrow();
        }
        fetchMock(reply(404, {}));
        await expect(stripeProvider.retrieve("pi_1")).rejects.toThrow();
    });
});

describe("Stripe refund", () => {
    it("refunds the PaymentIntent directly with Idempotency-Key refund:<orderId>", async () => {
        const fetch = fetchMock(reply(200, { id: "re_1", status: "succeeded", amount: 50000 }));
        const out = await stripeProvider.refund({ providerRef: "pi_1", orderId: ORDER_ID });
        expect(out).toEqual({ id: "re_1", status: "succeeded", amount: 50000 });
        expect(fetch).toHaveBeenCalledTimes(1);
        const [url, init] = fetch.mock.calls[0];
        expect(url).toBe("https://api.stripe.com/v1/refunds");
        expect(init.headers["Idempotency-Key"]).toBe(`refund:${ORDER_ID}`);
        const form = new URLSearchParams(init.body);
        expect(form.get("payment_intent")).toBe("pi_1");
        expect(form.get("reason")).toBe("requested_by_customer");
        expect(form.get("metadata[orderId]")).toBe(ORDER_ID);
    });
});

describe("Stripe cancel", () => {
    it("posts /payment_intents/{id}/cancel with Idempotency-Key cancel:<id>", async () => {
        const fetch = fetchMock(reply(200, { id: "pi_1", status: "canceled" }));
        await expect(stripeProvider.cancel("pi_1")).resolves.toBeUndefined();
        const [url, init] = fetch.mock.calls[0];
        expect(url).toBe("https://api.stripe.com/v1/payment_intents/pi_1/cancel");
        expect(init.method).toBe("POST");
        expect(init.headers.Authorization).toBe("Bearer sk_test_abc");
        expect(init.headers["Idempotency-Key"]).toBe("cancel:pi_1");
        expect(init.signal).toBeInstanceOf(AbortSignal);
    });
    it("throws with the HTTP status and Stripe error code on 4xx", async () => {
        fetchMock(reply(400, { error: { code: "payment_intent_unexpected_state" } }));
        await expect(stripeProvider.cancel("pi_1")).rejects.toThrow("Stripe cancel 400 payment_intent_unexpected_state");
        fetchMock(reply(500, {}));
        await expect(stripeProvider.cancel("pi_1")).rejects.toThrow("Stripe cancel 500 unknown");
    });
});

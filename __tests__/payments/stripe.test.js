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
const SESSION = { id: "cs_test_1", client_reference_id: PAYMENT_ID, amount_total: 50000, currency: "vnd", payment_status: "paid" };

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
    it("creates a session", async () => {
        const fetch = fetchMock(reply(200, { id: "cs_test_1", url: "https://checkout.stripe.com/c/pay/cs_test_1" }));
        const out = await stripeProvider.createCheckout(PAY);
        expect(out).toEqual({ providerRef: "cs_test_1", checkoutUrl: "https://checkout.stripe.com/c/pay/cs_test_1" });
        const [url, init] = fetch.mock.calls[0];
        expect(url).toBe("https://api.stripe.com/v1/checkout/sessions");
        expect(init.method).toBe("POST");
        expect(init.headers.Authorization).toBe("Bearer sk_test_abc");
        expect(init.headers["Content-Type"]).toBe("application/x-www-form-urlencoded");
        expect(init.headers["Idempotency-Key"]).toBe(`checkout:${PAYMENT_ID}`);
        expect(init.signal).toBeInstanceOf(AbortSignal);
        const form = new URLSearchParams(init.body);
        expect(form.get("mode")).toBe("payment");
        expect(form.get("payment_method_types[0]")).toBe("card");
        expect(form.get("line_items[0][price_data][currency]")).toBe("vnd");
        expect(form.get("line_items[0][price_data][unit_amount]")).toBe("50000");
        expect(form.get("line_items[0][price_data][product_data][name]")).toBe("Redis");
        expect(form.get("line_items[0][quantity]")).toBe("1");
        expect(form.get("client_reference_id")).toBe(PAYMENT_ID);
        expect(form.get("metadata[orderId]")).toBe(ORDER_ID);
        expect(form.get("metadata[paymentId]")).toBe(PAYMENT_ID);
        expect(form.get("payment_intent_data[metadata][paymentId]")).toBe(PAYMENT_ID);
        expect(form.get("success_url")).toBe(`https://app.test/orders/${ORDER_ID}`);
        expect(form.get("cancel_url")).toBe(`https://app.test/orders/${ORDER_ID}`);
        expect(Number(form.get("expires_at"))).toBeGreaterThan(Date.now() / 1000 + 30 * 60);
    });
    it("falls back to a default product name", async () => {
        const fetch = fetchMock(reply(200, { id: "cs_1", url: "https://x.test/" }));
        await stripeProvider.createCheckout({ ...PAY, courseTitle: undefined });
        expect(new URLSearchParams(fetch.mock.calls[0][1].body).get("line_items[0][price_data][product_data][name]")).toBe("CodeDev course");
    });
    it("throws on a 4xx/5xx/timeout and on a 200 without url", async () => {
        fetchMock(reply(402, { error: {} }));
        await expect(stripeProvider.createCheckout(PAY)).rejects.toThrow();
        fetchMock(reply(500, {}));
        await expect(stripeProvider.createCheckout(PAY)).rejects.toThrow();
        vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new DOMException("timeout", "TimeoutError")));
        await expect(stripeProvider.createCheckout(PAY)).rejects.toThrow();
        fetchMock(reply(200, { id: "cs_1" }));
        await expect(stripeProvider.createCheckout(PAY)).rejects.toThrow();
        fetchMock(reply(200, { id: "cs_1", url: 5 }));
        await expect(stripeProvider.createCheckout(PAY)).rejects.toThrow();
    });
});

describe("Stripe parseWebhook: checkout sessions", () => {
    it("maps checkout.session.completed paid to payment.succeeded", async () => {
        expect(await parse(event("checkout.session.completed", SESSION))).toEqual({
            eventId: "evt_1", type: "payment.succeeded", providerRef: "cs_test_1", paymentId: PAYMENT_ID, amountMinor: 50000, currency: "VND",
        });
    });
    it("returns null for checkout.session.completed with payment_status unpaid", async () => {
        expect(await parse(event("checkout.session.completed", { ...SESSION, payment_status: "unpaid" }))).toBeNull();
    });
    it("maps async_payment_succeeded, async_payment_failed and expired", async () => {
        const type = async (t, o = SESSION) => (await parse(event(t, o))).type;
        expect(await type("checkout.session.async_payment_succeeded")).toBe("payment.succeeded");
        expect(await type("checkout.session.async_payment_failed")).toBe("payment.failed");
        expect(await type("checkout.session.expired", { ...SESSION, payment_status: "unpaid" })).toBe("payment.cancelled");
    });
    it("returns null with an ids-only warning for a session this app did not create (no client_reference_id)", async () => {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => { });
        for (const missing of [null, undefined]) {
            expect(await parse(event("checkout.session.completed", { ...SESSION, client_reference_id: missing }))).toBeNull();
        }
        expect(warn).toHaveBeenCalledWith(expect.stringContaining("cs_test_1"));
        warn.mockRestore();
    });
    it("answers 400 when a session lacks id, client_reference_id or amount_total", async () => {
        for (const bad of [{ ...SESSION, id: "" }, { ...SESSION, id: 5 }, { ...SESSION, client_reference_id: 5 }, { ...SESSION, amount_total: "50000" }, { ...SESSION, amount_total: 1.5 }]) {
            expect(await statusOf(parse(event("checkout.session.completed", bad)))).toBe(400);
        }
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
        const noObject = JSON.stringify({ id: "evt_1", type: "checkout.session.completed", data: {} });
        expect(await statusOf(parse(noObject))).toBe(400);
        for (const raw of ["not json", "null", "[]", JSON.stringify({ id: "evt_1" }), JSON.stringify({ id: "evt_1", type: 5, data: { object: {} } }), JSON.stringify({ id: "evt_1", type: "x", data: { object: [] } })]) {
            expect(await statusOf(parse(raw))).toBe(400);
        }
        const raw = event("checkout.session.completed", SESSION);
        expect(await statusOf(parse(raw, signed(raw, "other-secret")))).toBe(401);
        expect(await statusOf(parse(raw, new Headers()))).toBe(401);
        expect(await statusOf(parse(raw + " ", signed(raw)))).toBe(401);
    });
    it("verifies the signature before looking at the body", async () => {
        expect(await statusOf(parse("not json", new Headers()))).toBe(401);
    });
    it("answers 400 for a missing or malformed event id", async () => {
        for (const id of [undefined, "", "evt bad", "e".repeat(201), 5]) {
            const raw = JSON.stringify({ id, type: "checkout.session.completed", data: { object: SESSION } });
            expect(await statusOf(parse(raw))).toBe(400);
        }
    });
});

describe("Stripe fetchStatus", () => {
    it("maps session status", async () => {
        const status = async (body) => {
            const fetch = fetchMock(reply(200, body));
            const out = await stripeProvider.fetchStatus("cs_test_1");
            expect(fetch.mock.calls[0][0]).toBe("https://api.stripe.com/v1/checkout/sessions/cs_test_1");
            return out;
        };
        expect(await status({ status: "complete", payment_status: "paid", amount_total: 50000 })).toEqual({ state: "paid", amountPaid: 50000 });
        expect(await status({ status: "expired", payment_status: "unpaid", amount_total: 50000 })).toEqual({ state: "closed", amountPaid: 0 });
        for (const body of [{ status: "open", payment_status: "unpaid" }, { status: "complete", payment_status: "unpaid" }, { status: "weird" }, {}]) {
            expect(await status(body)).toEqual({ state: "pending", amountPaid: 0 });
        }
    });
    it("throws on an HTTP error", async () => {
        fetchMock(reply(404, {}));
        await expect(stripeProvider.fetchStatus("cs_x")).rejects.toThrow();
    });
});

describe("Stripe refund", () => {
    it("refunds through the session's payment_intent with Idempotency-Key refund:<orderId>", async () => {
        const fetch = fetchMock(reply(200, { id: "cs_test_1", payment_intent: "pi_1" }), reply(200, { id: "re_1", status: "succeeded", amount: 50000 }));
        const out = await stripeProvider.refund({ providerRef: "cs_test_1", orderId: ORDER_ID });
        expect(out).toEqual({ id: "re_1", status: "succeeded", amount: 50000 });
        expect(fetch.mock.calls[0][0]).toBe("https://api.stripe.com/v1/checkout/sessions/cs_test_1");
        const [url, init] = fetch.mock.calls[1];
        expect(url).toBe("https://api.stripe.com/v1/refunds");
        expect(init.headers["Idempotency-Key"]).toBe(`refund:${ORDER_ID}`);
        const form = new URLSearchParams(init.body);
        expect(form.get("payment_intent")).toBe("pi_1");
        expect(form.get("reason")).toBe("requested_by_customer");
        expect(form.get("metadata[orderId]")).toBe(ORDER_ID);
    });
    it("throws when the session has no payment_intent", async () => {
        fetchMock(reply(200, { id: "cs_test_1", payment_intent: null }));
        await expect(stripeProvider.refund({ providerRef: "cs_test_1", orderId: ORDER_ID })).rejects.toThrow();
    });
});

import crypto from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { payosDataSignature, payosProvider, payosRequestSignature } from "@/services/payments/payos";
import { sha256Hex } from "@/services/payments/signature";
import { getWebhookProvider, ORDER_TTL_MINUTES, orderUrl } from "@/services/payments";

const KEY = "checksum-key-for-tests";
const hmac = (s) => crypto.createHmac("sha256", KEY).update(s, "utf8").digest("hex");
const ENV = { PAYOS_CLIENT_ID: "cid", PAYOS_API_KEY: "akey", PAYOS_CHECKSUM_KEY: KEY, NEXTAUTH_URL: "https://app.test/" };
const ORDER_ID = "ord_" + "a".repeat(32);
const PAY = { orderId: ORDER_ID, paymentId: "pay_0123456789abcdef0123456789abcdef", amountMinor: 50000, currency: "VND" };
const original = {};

const reply = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body });
const hook = (data, overrides = {}) => {
    const body = { code: "00", desc: "success", success: true, data, ...overrides };
    if (!("signature" in overrides)) body.signature = payosDataSignature(data, KEY);
    return JSON.stringify(body);
};
const PAID = { orderCode: 123, amount: 50000, reference: "TF1", paymentLinkId: "pl_1", currency: "VND", code: "00", desc: "ok" };
const parse = (raw) => payosProvider.parseWebhook(raw, new Headers());
const statusOf = (fn) => {
    try {
        fn();
    } catch (e) {
        return e.status;
    }
    return null;
};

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

describe("payOS signatures", () => {
    it("signs a create request over five fields in alphabetical order", () => {
        const input = { orderCode: 123, amount: 2000, description: "CDabc1234", returnUrl: "https://a.test/orders/x", cancelUrl: "https://a.test/orders/x" };
        expect(payosRequestSignature(input, KEY))
            .toBe(hmac("amount=2000&cancelUrl=https://a.test/orders/x&description=CDabc1234&orderCode=123&returnUrl=https://a.test/orders/x"));
    });
    it("signs webhook data: sorted keys, null as empty, undefined dropped, arrays as JSON with sorted keys", () => {
        const data = { orderCode: 123, amount: 2000, reference: "TF1", note: null, gone: undefined, items: [{ b: 1, a: 2 }] };
        expect(payosDataSignature(data, KEY)).toBe(hmac('amount=2000&items=[{"a":2,"b":1}]&note=&orderCode=123&reference=TF1'));
    });
    it("turns the strings null and undefined into empty", () => {
        expect(payosDataSignature({ a: "null", b: "undefined", c: 1 }, KEY)).toBe(hmac("a=&b=&c=1"));
    });
});

describe("payOS config helpers", () => {
    it("exposes the TTL and an unprefixed order URL without a double slash", () => {
        expect(ORDER_TTL_MINUTES).toBe(30);
        expect(orderUrl("x")).toBe("https://app.test/orders/x");
    });
    it("registers payos as a webhook provider when enabled", () => {
        expect(getWebhookProvider("payos")).toBe(payosProvider);
    });
});

describe("payosProvider.isEnabled", () => {
    it("is enabled only with all three keys", () => {
        expect(payosProvider.isEnabled()).toBe(true);
        for (const k of ["PAYOS_CLIENT_ID", "PAYOS_API_KEY", "PAYOS_CHECKSUM_KEY"]) {
            delete process.env[k];
            expect(payosProvider.isEnabled()).toBe(false);
            process.env[k] = ENV[k];
        }
    });
});

describe("payosProvider.createCheckout", () => {
    const ok = { code: "00", data: { paymentLinkId: "pl_1", checkoutUrl: "https://pay.payos.vn/web/pl_1", qrCode: "000201010212", description: "CD0123456" } };

    it("creates a link", async () => {
        vi.stubGlobal("fetch", vi.fn().mockResolvedValue(reply(200, ok)));
        const out = await payosProvider.createCheckout(PAY);
        expect(out).toEqual({ providerRef: "pl_1", checkoutUrl: "https://pay.payos.vn/web/pl_1", qrCode: "000201010212", description: "CD0123456" });
        const [url, init] = fetch.mock.calls[0];
        const body = JSON.parse(init.body);
        expect(url).toBe("https://api-merchant.payos.vn/v2/payment-requests");
        expect(init.method).toBe("POST");
        expect(init.headers).toMatchObject({ "x-client-id": "cid", "x-api-key": "akey" });
        expect(init.signal).toBeInstanceOf(AbortSignal);
        expect(body).toMatchObject({ description: "CD0123456", amount: 50000, returnUrl: `https://app.test/orders/${ORDER_ID}` });
        expect(body.cancelUrl).toBe(body.returnUrl);
        expect(Number.isSafeInteger(body.orderCode)).toBe(true);
        expect(body.expiredAt).toBeGreaterThan(Date.now() / 1000 + 29 * 60);
        expect(body.signature).toBe(payosRequestSignature(body, KEY));
    });
    it("rejects a non-VND currency without calling payOS", async () => {
        vi.stubGlobal("fetch", vi.fn());
        await expect(payosProvider.createCheckout({ ...PAY, currency: "USD" })).rejects.toThrow("only supports VND");
        expect(fetch).not.toHaveBeenCalled();
    });
    it("throws when payOS answers 200 with code other than 00", async () => {
        vi.stubGlobal("fetch", vi.fn().mockResolvedValue(reply(200, { code: "20", desc: "bad" })));
        await expect(payosProvider.createCheckout(PAY)).rejects.toThrow("payOS error code 20");
    });
    it("throws when the answer has no checkoutUrl or paymentLinkId", async () => {
        vi.stubGlobal("fetch", vi.fn().mockResolvedValue(reply(200, { code: "00", data: { paymentLinkId: "pl_1" } })));
        await expect(payosProvider.createCheckout(PAY)).rejects.toThrow("no checkout link");
    });
    it("returns qrCode null when the answer has no qrCode (the service falls back to the link)", async () => {
        for (const qrCode of [undefined, "", 5]) {
            vi.stubGlobal("fetch", vi.fn().mockResolvedValue(reply(200, { code: "00", data: { ...ok.data, qrCode } })));
            await expect(payosProvider.createCheckout(PAY)).resolves.toMatchObject({ providerRef: "pl_1", checkoutUrl: ok.data.checkoutUrl, qrCode: null });
        }
    });
    it("throws on 429, 500 and timeout", async () => {
        for (const status of [429, 500]) {
            vi.stubGlobal("fetch", vi.fn().mockResolvedValue(reply(status, {})));
            await expect(payosProvider.createCheckout(PAY)).rejects.toThrow(`payOS HTTP ${status}`);
        }
        vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new DOMException("timed out", "TimeoutError")));
        await expect(payosProvider.createCheckout(PAY)).rejects.toThrow("timed out");
    });
});

describe("payosProvider.parseWebhook", () => {
    it("parses a paid webhook", () => {
        expect(parse(hook(PAID))).toEqual({
            eventId: "pl_1:TF1", type: "payment.succeeded", providerRef: "pl_1", paymentId: null, amountMinor: 50000, currency: "VND",
        });
    });
    it("returns null when data.code is not 00", () => {
        expect(parse(hook({ ...PAID, code: "01" }))).toBeNull();
    });
    it("throws 401 INVALID_SIGNATURE on a wrong, missing or non-string signature", () => {
        for (const raw of [
            hook(PAID, { signature: "0".repeat(64) }),
            hook({ ...PAID, amount: 1 }, { signature: payosDataSignature(PAID, KEY) }),
            hook(PAID, { signature: undefined }),
            hook(PAID, { signature: 123 }),
            hook(PAID, { signature: null }),
            hook(PAID, { signature: "zz" }),
        ]) {
            let err;
            try {
                parse(raw);
            } catch (e) {
                err = e;
            }
            expect(err?.status).toBe(401);
            expect(err.errorCode).toBe("INVALID_SIGNATURE");
        }
    });
    it("answers 400 or 401, never anything else, when data is missing or not an object", () => {
        for (const raw of ["not json", "null", "[]", '"x"', "{}", '{"data":null}', '{"data":"x"}', '{"data":[1]}', '{"data":5,"signature":"a"}', '{"data":{"a":{"toString":1}},"signature":"x"}']) {
            expect([400, 401]).toContain(statusOf(() => parse(raw)));
        }
    });
    it("throws 400 when paymentLinkId or reference is empty or amount is not a safe integer", () => {
        for (const data of [
            { ...PAID, paymentLinkId: "" }, { ...PAID, paymentLinkId: 5 }, { ...PAID, reference: "" }, { ...PAID, reference: undefined },
            { ...PAID, amount: 1.5 }, { ...PAID, amount: "5" }, { ...PAID, amount: 2 ** 60 },
        ]) {
            expect(statusOf(() => parse(hook(data)))).toBe(400);
        }
    });
    it("hashes a reference outside [A-Za-z0-9_.-] into the event id", () => {
        const reference = "FT 26/11:x";
        expect(parse(hook({ ...PAID, reference })).eventId).toBe("pl_1:" + sha256Hex(reference));
    });
});

describe("payosProvider.fetchStatus", () => {
    const status = (s, amountPaid = 0) => vi.stubGlobal("fetch", vi.fn().mockResolvedValue(reply(200, { code: "00", data: { status: s, amountPaid } })));

    it("maps link statuses", async () => {
        const table = { PAID: "paid", CANCELLED: "closed", EXPIRED: "closed", FAILED: "failed", PENDING: "pending", PROCESSING: "pending", UNDERPAID: "pending", WEIRD: "pending" };
        for (const [from, state] of Object.entries(table)) {
            status(from, 777);
            await expect(payosProvider.fetchStatus("pl_1")).resolves.toEqual({ state, amountPaid: 777 });
        }
        const [url, init] = fetch.mock.calls[0];
        expect(url).toBe("https://api-merchant.payos.vn/v2/payment-requests/pl_1");
        expect(init.headers).toMatchObject({ "x-client-id": "cid", "x-api-key": "akey" });
    });
    it("treats a missing or non-numeric amountPaid as 0", async () => {
        vi.stubGlobal("fetch", vi.fn().mockResolvedValue(reply(200, { code: "00", data: { status: "PAID" } })));
        await expect(payosProvider.fetchStatus("pl_1")).resolves.toEqual({ state: "paid", amountPaid: 0 });
    });
    it("throws on HTTP errors and non-00 codes", async () => {
        vi.stubGlobal("fetch", vi.fn().mockResolvedValue(reply(500, {})));
        await expect(payosProvider.fetchStatus("pl_1")).rejects.toThrow("payOS HTTP 500");
        vi.stubGlobal("fetch", vi.fn().mockResolvedValue(reply(200, { code: "20" })));
        await expect(payosProvider.fetchStatus("pl_1")).rejects.toThrow("payOS error code 20");
    });
});

describe("payosProvider.cancel", () => {
    it("posts the cancel request with the reason", async () => {
        vi.stubGlobal("fetch", vi.fn().mockResolvedValue(reply(200, { code: "00", desc: "success", data: { status: "CANCELLED" } })));
        await expect(payosProvider.cancel("pl_1")).resolves.toBeUndefined();
        const [url, init] = fetch.mock.calls[0];
        expect(url).toBe("https://api-merchant.payos.vn/v2/payment-requests/pl_1/cancel");
        expect(init.method).toBe("POST");
        expect(init.headers).toMatchObject({ "x-client-id": "cid", "x-api-key": "akey" });
        expect(init.signal).toBeInstanceOf(AbortSignal);
        expect(JSON.parse(init.body)).toEqual({ cancellationReason: "Customer switched payment method" });
    });
    it("throws on an HTTP error or a non-00 code", async () => {
        vi.stubGlobal("fetch", vi.fn().mockResolvedValue(reply(400, { code: "231", desc: "paid" })));
        await expect(payosProvider.cancel("pl_1")).rejects.toThrow("payOS cancel 400 231");
        vi.stubGlobal("fetch", vi.fn().mockResolvedValue(reply(500, {})));
        await expect(payosProvider.cancel("pl_1")).rejects.toThrow("payOS cancel 500 unknown");
        vi.stubGlobal("fetch", vi.fn().mockResolvedValue(reply(200, { code: "20", desc: "bad" })));
        await expect(payosProvider.cancel("pl_1")).rejects.toThrow("payOS cancel 200 20");
    });
});

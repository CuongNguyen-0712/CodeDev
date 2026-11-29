import crypto from "node:crypto";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * Money checkout, provider webhooks and offers against a real PostgreSQL (DATABASE_URL). Provider
 * HTTP calls are stubbed with `fetch`. Fixtures use the PAY_ prefix and are removed in afterAll
 * (identity.audit_log is append-only and stays). The helpers below are shared by later payment tests.
 */
const hasDb = Boolean(process.env.DATABASE_URL);
const TAG = `PAY_${Date.now().toString(36)}${crypto.randomBytes(2).toString("hex")}`;
const STRIPE_SECRET = "whsec_test_x";
const PAYOS_CHECKSUM = "payos-checksum-key-for-tests";
const MOCK_SECRET = crypto.randomBytes(24).toString("hex");

let sql, dbPool, commerceService, commerceDb, adminService, generateSonyflake, webhookPOST, payosDataSignature, signatureHeader;

const users = {};
const SYNC_USERS = Array.from({ length: 30 }, (_, i) => `s${i}`);
const REC_USERS = Array.from({ length: 10 }, (_, i) => `r${i}`);
const REF_USERS = Array.from({ length: 24 }, (_, i) => `x${i}`);
const SW_USERS = Array.from({ length: 18 }, (_, i) => `w${i}`);
const CAN_USERS = Array.from({ length: 6 }, (_, i) => `u${i}`);
const courses = {};
const originalFetch = globalThis.fetch;
let seq = 0;
const next = () => `${TAG}${++seq}`;

const one = async (text, params) => (await sql(text, params)).rows[0];
const key = () => crypto.randomUUID();

async function makeUser(name) {
    const id = generateSonyflake();
    const publicId = `${TAG}_${name}`;
    await sql(
        `INSERT INTO identity.users (id, public_id, username, email, email_verified) VALUES ($1, $2, $3, $4, true)`,
        [id, publicId, publicId, `${publicId}@test.invalid`]
    );
    await sql(`INSERT INTO profile.info (user_id, surname, name) VALUES ($1, 'Test', $2)`, [id, name.slice(0, 30)]);
    users[name] = { id: String(id), publicId };
    return users[name];
}

async function makeCourse(name, { money = 50000 } = {}) {
    const publicId = `${TAG}-${name}`;
    const course = await one(
        `INSERT INTO catalog.course (title, concept, description, instructor, public_id, language_id, category_id, level, access_model, publish_status)
         VALUES ($1, 'test', 'test course', 'Test', $2, (SELECT MIN(id) FROM catalog.language), (SELECT MIN(id) FROM catalog.category), 'intermediate', 'premium', 'published')
         RETURNING id`,
        [`Test ${name} ${TAG}`, publicId]
    );
    await sql(`INSERT INTO commerce.offer (public_id, course_id, price_type, amount, currency) VALUES ($1, $2, 'money', $3, 'VND')`,
        [`ofr_${TAG}_${name}_m`, course.id, money]);
    courses[name] = { id: String(course.id), publicId };
    return courses[name];
}

/**
 * Replaces global fetch. `routes` maps "METHOD /path-fragment" to a JSON body or a function
 * (url, init) -> body | Response. Returns the recorded calls. Unmatched calls fail the test.
 */
function stubFetch(routes) {
    const calls = [];
    vi.stubGlobal("fetch", async (url, init = {}) => {
        const method = init.method || "GET";
        calls.push({ url: String(url), method, init });
        const hit = Object.entries(routes).find(([route]) => {
            const [m, fragment] = route.split(" ");
            return m === method && String(url).includes(fragment);
        });
        if (!hit) throw new Error(`unexpected fetch ${method} ${url}`);
        const out = typeof hit[1] === "function" ? await hit[1](String(url), init) : hit[1];
        return out instanceof Response ? out : new Response(JSON.stringify(out), { status: 200, headers: { "content-type": "application/json" } });
    });
    return calls;
}

const payosCheckoutRoute = () => ({
    "POST /v2/payment-requests": () => ({ code: "00", desc: "success", data: { paymentLinkId: next(), checkoutUrl: `https://pay.payos.vn/web/${next()}`, qrCode: "00020101021238570010A000000727" } }),
});
const stripeCheckoutRoute = () => ({
    "POST /payment_intents": () => ({ id: `pi_test_${next()}`, client_secret: `pi_secret_${next()}`, status: "requires_payment_method" }),
});

async function post(provider, rawBody, headers = {}) {
    const req = new Request(`http://localhost/api/webhooks/payments/${provider}`, {
        method: "POST",
        body: rawBody,
        headers: { "content-type": "application/json", ...headers },
    });
    const res = await webhookPOST(req, { params: Promise.resolve({ provider }) });
    return { status: res.status, body: await res.json() };
}

/** Signed payOS delivery; `data` is the payload's `data` object, `signature` overrides the computed one. */
async function payosWebhook(data, { signature } = {}) {
    const body = { code: "00", desc: "success", success: true, data, signature: signature ?? payosDataSignature(data, PAYOS_CHECKSUM) };
    return post("payos", JSON.stringify(body));
}

/** Signed Stripe delivery; `secret` overrides the signing secret. */
async function stripeWebhook(event, { secret = process.env.STRIPE_WEBHOOK_SECRET } = {}) {
    const rawBody = JSON.stringify(event);
    return post("stripe", rawBody, { "stripe-signature": signatureHeader(secret, rawBody) });
}

const checkoutAs = (user, course, method) =>
    commerceService.checkout({ userId: user.publicId, courseId: course.publicId, idempotencyKey: key(), method });

const activeEntitlementCount = async (orderId) =>
    Number((await one(
        `SELECT COUNT(*)::int AS n FROM commerce.entitlement e JOIN commerce.orders o ON o.id = e.order_id
         WHERE o.public_id = $1 AND e.status = 'active'`,
        [orderId]
    )).n);

const paymentOf = (orderId) =>
    one(
        `SELECT p.public_id, p.provider, p.provider_ref, p.amount_minor, p.currency FROM commerce.payment p
         JOIN commerce.orders o ON o.id = p.order_id WHERE o.public_id = $1`,
        [orderId]
    );

const orderRow = (orderId) => one(`SELECT status, failure_reason FROM commerce.orders WHERE public_id = $1`, [orderId]);
const eventCount = async (eventId) => Number((await one(`SELECT COUNT(*)::int AS n FROM commerce.payment_event WHERE event_id = $1`, [eventId])).n);

const payosPaid = (payment, over = {}) => ({
    orderCode: 123, amount: Number(payment.amount_minor), description: "CD", accountNumber: "1", reference: next(),
    transactionDateTime: "2026-11-27 10:00:00", currency: "VND", paymentLinkId: payment.provider_ref, code: "00", desc: "success", ...over,
});
const stripeCompleted = (payment, over = {}) => ({
    id: `evt_${next()}`, type: "payment_intent.succeeded",
    data: { object: { id: payment.provider_ref, metadata: { paymentId: payment.public_id }, amount_received: Number(payment.amount_minor), currency: "vnd", ...over } },
});

/** Sets env vars for one test; afterEach restores the baseline. */
const baseline = {};
function setEnv(vars) {
    for (const [name, value] of Object.entries(vars)) {
        if (!(name in baseline)) baseline[name] = process.env[name];
        if (value === undefined) delete process.env[name];
        else process.env[name] = value;
    }
}
const providerEnv = () => ({
    PAYMENT_METHODS: "vietqr,card",
    PAYMENT_PROVIDER: "payos",
    PAYMENT_MOCK_WEBHOOK_SECRET: MOCK_SECRET,
    PAYOS_CLIENT_ID: "client", PAYOS_API_KEY: "api", PAYOS_CHECKSUM_KEY: PAYOS_CHECKSUM,
    STRIPE_SECRET_KEY: "sk_test_x", STRIPE_WEBHOOK_SECRET: STRIPE_SECRET,
});

describe.skipIf(!hasDb)("payments: checkout by method and provider webhooks (PostgreSQL)", () => {
    beforeAll(async () => {
        ({ sql, dbPool } = await import("@/lib/db"));
        ({ commerceService } = await import("@/services/commerce.service"));
        ({ commerceDb } = await import("@/db/commerce.db"));
        ({ adminService } = await import("@/services/admin.service"));
        ({ generateSonyflake } = await import("@/lib/sonyflake"));
        ({ POST: webhookPOST } = await import("@/app/api/webhooks/payments/[provider]/route"));
        ({ payosDataSignature } = await import("@/services/payments/payos"));
        ({ signatureHeader } = await import("@/services/payments/signature"));
        const ready = await one(`SELECT to_regclass('commerce.entitlement') AS t`);
        if (!ready.t) throw new Error("Run `npm run db:migrate` first");

        for (const name of ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j", "k", "l", "m", "n", ...SYNC_USERS, ...REC_USERS, ...REF_USERS, ...SW_USERS, ...CAN_USERS, "adm"]) await makeUser(name);
        await makeCourse("main");
        await makeCourse("retitle");
        await makeCourse("cheap", { money: 10000 });
        await makeCourse("both");
        for (const name of ["reprice", "reprice2", "reprice3"]) await makeCourse(name);
    });

    afterEach(() => {
        vi.unstubAllGlobals();
        globalThis.fetch = originalFetch;
        for (const [name, value] of Object.entries(baseline)) {
            if (value === undefined) delete process.env[name];
            else process.env[name] = value;
            delete baseline[name];
        }
    });

    afterAll(async () => {
        if (!dbPool) return;
        const client = await dbPool.connect();
        try {
            await client.query("BEGIN");
            const userIds = Object.values(users).map((u) => u.id);
            const courseIds = Object.values(courses).map((c) => c.id);
            const orders = `SELECT id FROM commerce.orders WHERE user_id = ANY($1::bigint[])`;
            await client.query(`DELETE FROM commerce.payment_event WHERE event_id LIKE $1 OR payment_id IN (SELECT id FROM commerce.payment WHERE order_id IN (SELECT id FROM commerce.orders WHERE user_id = ANY($2::bigint[])))`, [`%${TAG}%`, userIds]);
            await client.query(`DELETE FROM commerce.payment WHERE order_id IN (${orders})`, [userIds]);
            await client.query(`DELETE FROM commerce.entitlement WHERE user_id = ANY($1::bigint[])`, [userIds]);
            await client.query(`DELETE FROM commerce.order_items WHERE order_id IN (${orders})`, [userIds]);
            await client.query(`DELETE FROM commerce.orders WHERE user_id = ANY($1::bigint[])`, [userIds]);
            await client.query(`DELETE FROM commerce.offer WHERE course_id = ANY($1::bigint[])`, [courseIds]);
            await client.query(`DELETE FROM identity.users WHERE id = ANY($1::bigint[])`, [userIds]);
            await client.query(`DELETE FROM catalog.course WHERE id = ANY($1::bigint[])`, [courseIds]);
            await client.query("COMMIT");
        } catch (error) {
            await client.query("ROLLBACK").catch(() => { });
            throw error;
        } finally {
            client.release();
        }
    });

    it("vietqr checkout uses PAYMENT_PROVIDER and card checkout uses stripe", async () => {
        setEnv(providerEnv());
        const calls = stubFetch({ ...payosCheckoutRoute(), ...stripeCheckoutRoute() });

        const viaPayos = await checkoutAs(users.a, courses.main, "vietqr");
        expect((await paymentOf(viaPayos.orderId)).provider).toBe("payos");
        expect(viaPayos.checkoutUrl).toContain("pay.payos.vn");

        const viaStripe = await checkoutAs(users.b, courses.main, "card");
        expect((await paymentOf(viaStripe.orderId)).provider).toBe("stripe");
        expect(viaStripe.checkoutUrl).toBeUndefined();
        // The course title reaches Stripe as the product name.
        const stripeCall = calls.find((c) => c.url.endsWith("/payment_intents"));
        expect(decodeURIComponent(stripeCall.init.body)).toContain(`Test main ${TAG}`);

        setEnv({ PAYMENT_PROVIDER: "mock" });
        const viaMock = await checkoutAs(users.c, courses.main);
        expect((await paymentOf(viaMock.orderId)).provider).toBe("mock");
    });

    it("card checkout answers 503 PAYMENTS_DISABLED when stripe is off or card is not in PAYMENT_METHODS", async () => {
        setEnv({ ...providerEnv(), STRIPE_WEBHOOK_SECRET: "" });
        stubFetch({ ...payosCheckoutRoute(), ...stripeCheckoutRoute() });
        await expect(checkoutAs(users.d, courses.main, "card")).rejects.toMatchObject({ status: 503, errorCode: "PAYMENTS_DISABLED" });

        setEnv({ STRIPE_WEBHOOK_SECRET: STRIPE_SECRET, PAYMENT_METHODS: "vietqr" });
        await expect(checkoutAs(users.d, courses.main, "card")).rejects.toMatchObject({ status: 503, errorCode: "PAYMENTS_DISABLED" });
    });

    it("with PAYMENT_METHODS=vietqr and stripe keys set, offers list only vietqr but a Stripe webhook is still processed", async () => {
        setEnv(providerEnv());
        stubFetch({ ...payosCheckoutRoute(), ...stripeCheckoutRoute() });
        const order = await checkoutAs(users.e, courses.main, "card");
        const payment = await paymentOf(order.orderId);

        setEnv({ PAYMENT_METHODS: "vietqr" });
        expect((await commerceService.getOffers({ courseId: courses.main.publicId })).money.methods).toEqual(["vietqr"]);
        const res = await stripeWebhook(stripeCompleted(payment));
        expect(res).toMatchObject({ status: 200, body: { result: "granted" } });
        expect(await activeEntitlementCount(order.orderId)).toBe(1);
    });

    it("offers list vietqr and card at 50000 VND and only vietqr at 10000 VND", async () => {
        setEnv(providerEnv());
        expect((await commerceService.getOffers({ courseId: courses.main.publicId })).money).toMatchObject({ amountMinor: 50000, currency: "VND", methods: ["vietqr", "card"] });
        expect((await commerceService.getOffers({ courseId: courses.cheap.publicId })).money.methods).toEqual(["vietqr"]);
    });

    it("a signed payOS paid webhook grants once; a repeat is duplicate", async () => {
        setEnv(providerEnv());
        stubFetch(payosCheckoutRoute());
        const order = await checkoutAs(users.f, courses.main, "vietqr");
        const data = payosPaid(await paymentOf(order.orderId));

        expect(await payosWebhook(data)).toMatchObject({ status: 200, body: { received: true, result: "granted" } });
        expect(await payosWebhook(data)).toMatchObject({ status: 200, body: { result: "duplicate" } });
        expect(await activeEntitlementCount(order.orderId)).toBe(1);
    });

    it("a signed Stripe payment_intent.succeeded grants once; a repeat is duplicate", async () => {
        setEnv(providerEnv());
        stubFetch(stripeCheckoutRoute());
        const order = await checkoutAs(users.g, courses.main, "card");
        const event = stripeCompleted(await paymentOf(order.orderId));

        expect(await stripeWebhook(event)).toMatchObject({ status: 200, body: { result: "granted" } });
        expect(await stripeWebhook(event)).toMatchObject({ status: 200, body: { result: "duplicate" } });
        expect(await activeEntitlementCount(order.orderId)).toBe(1);
    });

    it("a full charge.refunded revokes access; charge.dispute.created revokes access", async () => {
        setEnv(providerEnv());
        const intents = {};
        const calls = stubFetch({
            ...stripeCheckoutRoute(),
            "GET /payment_intents/": (url) => ({ id: "pi", metadata: { paymentId: intents[decodeURIComponent(url.split("/").pop())] } }),
        });

        for (const [name, type] of [["h", "charge.refunded"], ["i", "charge.dispute.created"]]) {
            const order = await checkoutAs(users[name], courses.main, "card");
            const payment = await paymentOf(order.orderId);
            expect(await stripeWebhook(stripeCompleted(payment))).toMatchObject({ body: { result: "granted" } });
            expect(await activeEntitlementCount(order.orderId)).toBe(1);

            intents[`pi_${name}`] = payment.public_id;
            const res = await stripeWebhook({ id: `evt_${next()}`, type, data: { object: { payment_intent: `pi_${name}`, refunded: true } } });
            expect(res).toMatchObject({ status: 200, body: { result: "revoked" } });
            expect(await activeEntitlementCount(order.orderId)).toBe(0);
        }
        expect(calls.filter((c) => c.method === "GET")).toHaveLength(2);
    });

    it("a Stripe charge event whose PaymentIntent lookup fails answers 5xx so Stripe retries", async () => {
        setEnv(providerEnv());
        stubFetch({ "GET /payment_intents/": () => new Response("{}", { status: 500 }) });
        const res = await stripeWebhook({ id: `evt_${next()}`, type: "charge.refunded", data: { object: { payment_intent: "pi_x", refunded: true } } });
        expect(res.status).toBeGreaterThanOrEqual(500);
    });

    it("an ignorable event answers 200 ignored and writes no payment_event", async () => {
        setEnv(providerEnv());
        const linkId = next();
        const res = await payosWebhook(payosPaid({ provider_ref: linkId, amount_minor: 1 }, { code: "01", desc: "failed" }));
        expect(res).toMatchObject({ status: 200, body: { received: true, result: "ignored" } });
        expect((await one(`SELECT COUNT(*)::int AS n FROM commerce.payment_event WHERE provider_ref = $1`, [linkId])).n).toBe(0);

        const eventId = `evt_${next()}`;
        expect(await stripeWebhook({ id: eventId, type: "customer.created", data: { object: { id: "cus_x" } } }))
            .toMatchObject({ status: 200, body: { result: "ignored" } });
        expect(await eventCount(eventId)).toBe(0);
    });

    it("the payOS confirm-webhook sample answers 200 unknown_payment", async () => {
        setEnv(providerEnv());
        const sample = {
            orderCode: 123, amount: 3000, description: "VQRIO123", accountNumber: "12345678", reference: "TF230204212323",
            transactionDateTime: "2023-02-04 18:25:00", currency: "VND", paymentLinkId: `${TAG}-sample`, code: "00", desc: "success",
        };
        expect(await payosWebhook(sample)).toMatchObject({ status: 200, body: { result: "unknown_payment" } });
    });

    it("bad signatures answer 401 for both providers", async () => {
        setEnv(providerEnv());
        const data = payosPaid({ provider_ref: next(), amount_minor: 1 });
        expect((await payosWebhook(data, { signature: "0".repeat(64) })).status).toBe(401);
        expect((await stripeWebhook(stripeCompleted({ provider_ref: "cs_x", public_id: "pay_x", amount_minor: 1 }), { secret: "whsec_wrong" })).status).toBe(401);
    });

    it("a payOS paid amount below the order amount grants nothing", async () => {
        setEnv(providerEnv());
        stubFetch(payosCheckoutRoute());
        const order = await checkoutAs(users.j, courses.main, "vietqr");
        const payment = await paymentOf(order.orderId);

        expect(await payosWebhook(payosPaid(payment, { amount: Number(payment.amount_minor) - 1 }))).toMatchObject({ status: 200, body: { result: "amount_mismatch" } });
        expect(await activeEntitlementCount(order.orderId)).toBe(0);
    });

    it("paying the same course by both methods leaves the second order already_owned_refund_required", async () => {
        setEnv(providerEnv());
        stubFetch({ ...payosCheckoutRoute(), ...stripeCheckoutRoute() });
        const viaPayos = await checkoutAs(users.k, courses.both, "vietqr");
        const viaStripe = await checkoutAs(users.k, courses.both, "card");
        expect(viaStripe.orderId).not.toBe(viaPayos.orderId);

        expect(await payosWebhook(payosPaid(await paymentOf(viaPayos.orderId)))).toMatchObject({ body: { result: "granted" } });
        expect(await stripeWebhook(stripeCompleted(await paymentOf(viaStripe.orderId)))).toMatchObject({ body: { result: "already_owned" } });

        expect((await orderRow(viaStripe.orderId)).failure_reason).toBe("already_owned_refund_required");
        expect(await activeEntitlementCount(viaPayos.orderId)).toBe(1);
        expect(await activeEntitlementCount(viaStripe.orderId)).toBe(0);
    });

    it("a provider answering 200 with an error body makes checkout answer 502 PROVIDER_UNAVAILABLE and closes the order", async () => {
        setEnv(providerEnv());
        stubFetch({ "POST /v2/payment-requests": { code: "20", desc: "error", data: null } });
        await expect(checkoutAs(users.l, courses.main, "vietqr")).rejects.toMatchObject({ status: 502, errorCode: "PROVIDER_UNAVAILABLE" });
        const row = await one(
            `SELECT p.status FROM commerce.payment p JOIN commerce.orders o ON o.id = p.order_id WHERE o.user_id = $1`, [users.l.id]);
        expect(row.status).toBe("failed");
    });

    describe("typed checkout result and cancel on method switch", () => {
        const payosCreate = payosCheckoutRoute()["POST /v2/payment-requests"];
        const pendingCount = async (user, course) =>
            Number((await one(
                `SELECT COUNT(*)::int AS n FROM commerce.orders o
                 JOIN commerce.order_items oi ON oi.order_id = o.id JOIN catalog.course c ON c.id = oi.course_id
                 WHERE o.user_id = $1 AND c.public_id = $2 AND o.status = 'pending'`,
                [user.id, course.publicId]
            )).n);
        const checkoutUrlOf = async (orderId) =>
            (await one(`SELECT p.checkout_url FROM commerce.payment p JOIN commerce.orders o ON o.id = p.order_id WHERE o.public_id = $1`, [orderId])).checkout_url;

        /** payOS create/cancel/status and Stripe create/cancel; `cancel`/`status` are functions the test can make throw. */
        function switchStub({ cancelPayos = () => ({ code: "00", desc: "success", data: {} }), payosStatus = () => ({ code: "00", desc: "success", data: { status: "PENDING", amountPaid: 0 } }) } = {}) {
            return stubFetch({
                "POST /v2/payment-requests": (url) => (url.endsWith("/cancel") ? cancelPayos() : payosCreate()),
                "GET /v2/payment-requests/": () => payosStatus(),
                "POST /payment_intents": (url) => (url.endsWith("/cancel") ? { status: "canceled" } : stripeCheckoutRoute()["POST /payment_intents"]()),
            });
        }
        const calledCancel = (calls) => calls.filter((c) => c.method === "POST" && c.url.endsWith("/cancel"));

        it("card checkout returns kind card with clientSecret and amount, and stores no checkout_url", async () => {
            setEnv(providerEnv());
            stubFetch(stripeCheckoutRoute());
            const result = await checkoutAs(users.w0, courses.main, "card");
            expect(result).toMatchObject({ kind: "card", amountMinor: 50000, currency: "VND" });
            expect(result.clientSecret).toMatch(/^pi_secret_/);
            expect(result).not.toHaveProperty("checkoutUrl");
            expect(await checkoutUrlOf(result.orderId)).toBeNull();
        });

        it("repeating card checkout with the same key returns the same clientSecret (Stripe idempotency)", async () => {
            setEnv(providerEnv());
            const secrets = {};
            const calls = stubFetch({
                "POST /payment_intents": () => ({ id: "pi_test_same", client_secret: (secrets.pi_test_same = `pi_secret_${next()}`), status: "requires_payment_method" }),
                "GET /payment_intents/": (url) => ({ id: "pi_test_same", client_secret: secrets[decodeURIComponent(url.split("/").pop())], status: "requires_payment_method" }),
            });
            const input = { userId: users.w1.publicId, courseId: courses.main.publicId, idempotencyKey: key(), method: "card" };
            const first = await commerceService.checkout(input);
            const again = await commerceService.checkout(input);
            expect(again).toMatchObject({ kind: "card", orderId: first.orderId, clientSecret: first.clientSecret });
            expect(calls.filter((c) => c.method === "POST")).toHaveLength(1);
        });

        it("card checkout whose PaymentIntent is already succeeded returns kind order", async () => {
            setEnv(providerEnv());
            stubFetch({ "POST /payment_intents": () => ({ id: `pi_test_${next()}`, client_secret: "pi_secret_done", status: "succeeded" }) });
            const result = await checkoutAs(users.w2, courses.main, "card");
            expect(result).toEqual({ orderId: expect.any(String), kind: "order" });
        });

        it("payOS checkout returns kind qr with qrCode, description, expiresAt", async () => {
            setEnv(providerEnv());
            stubFetch(payosCheckoutRoute());
            const result = await checkoutAs(users.w3, courses.main, "vietqr");
            const expires = (await one(`SELECT expires_at FROM commerce.orders WHERE public_id = $1`, [result.orderId])).expires_at;
            expect(result).toMatchObject({ kind: "qr", qrCode: "00020101021238570010A000000727", amountMinor: 50000, currency: "VND", expiresAt: expires.toISOString() });
            expect(result.description).toMatch(/^CD/);
            expect(result.checkoutUrl).toContain("pay.payos.vn");
        });

        it("a payOS answer without qrCode returns kind redirect with the payOS url", async () => {
            setEnv(providerEnv());
            stubFetch({ "POST /v2/payment-requests": () => ({ code: "00", desc: "success", data: { paymentLinkId: next(), checkoutUrl: "https://pay.payos.vn/web/no_qr" } }) });
            const result = await checkoutAs(users.m, courses.main, "vietqr");
            expect(result).toEqual({ orderId: expect.any(String), kind: "redirect", checkoutUrl: "https://pay.payos.vn/web/no_qr", amountMinor: 50000, currency: "VND" });
        });

        it("reusing a pending payOS order returns kind redirect with the payOS url", async () => {
            setEnv(providerEnv());
            const calls = stubFetch(payosCheckoutRoute());
            const first = await checkoutAs(users.w4, courses.main, "vietqr");
            const again = await checkoutAs(users.w4, courses.main, "vietqr");
            expect(again).toEqual({ orderId: first.orderId, kind: "redirect", checkoutUrl: first.checkoutUrl, amountMinor: 50000, currency: "VND" });
            expect(calls).toHaveLength(1);
        });

        it("mock checkout returns kind redirect to /checkout/mock/<orderId>", async () => {
            setEnv({ ...providerEnv(), PAYMENT_PROVIDER: "mock" });
            const result = await checkoutAs(users.w5, courses.main, "vietqr");
            expect(result).toMatchObject({ kind: "redirect", checkoutUrl: `/checkout/mock/${result.orderId}`, amountMinor: 50000, currency: "VND" });
        });

        it("switching VietQR -> card cancels the payOS link and closes the old order", async () => {
            setEnv(providerEnv());
            const calls = switchStub();
            const old = await checkoutAs(users.w6, courses.main, "vietqr");
            const ref = (await paymentOf(old.orderId)).provider_ref;

            const result = await checkoutAs(users.w6, courses.main, "card");
            expect(result.kind).toBe("card");
            expect(calledCancel(calls).map((c) => c.url)).toEqual([expect.stringContaining(`/v2/payment-requests/${ref}/cancel`)]);
            expect((await orderRow(old.orderId)).status).toBe("cancelled");
            expect(await eventCount(`${ref}:switch:cancelled`)).toBe(1);
            expect(await pendingCount(users.w6, courses.main)).toBe(1);
        });

        it("switch when the old link was already paid grants access and the new checkout is 409 ALREADY_OWNED", async () => {
            setEnv(providerEnv());
            let paid = false;
            switchStub({
                cancelPayos: () => { throw new Error("already paid"); },
                payosStatus: () => ({ code: "00", desc: "success", data: { status: paid ? "PAID" : "PENDING", amountPaid: paid ? 50000 : 0 } }),
            });
            const old = await checkoutAs(users.w7, courses.main, "vietqr");
            paid = true;

            await expect(checkoutAs(users.w7, courses.main, "card")).rejects.toMatchObject({ code: "CD409" });
            expect(await activeEntitlementCount(old.orderId)).toBe(1);
            expect((await orderRow(old.orderId)).status).toBe("completed");
        });

        it("switch when the provider is down still creates the new order", async () => {
            setEnv(providerEnv());
            switchStub({
                cancelPayos: () => { throw new Error("down"); },
                payosStatus: () => { throw new Error("down"); },
            });
            const old = await checkoutAs(users.w8, courses.main, "vietqr");

            const result = await checkoutAs(users.w8, courses.main, "card");
            expect(result.kind).toBe("card");
            expect((await orderRow(old.orderId)).status).toBe("pending");
        });

        it("VietQR -> card -> VietQR leaves at most one pending order", async () => {
            setEnv(providerEnv());
            const calls = switchStub();
            await checkoutAs(users.w9, courses.main, "vietqr");
            expect(await pendingCount(users.w9, courses.main)).toBe(1);
            const card = await checkoutAs(users.w9, courses.main, "card");
            expect(await pendingCount(users.w9, courses.main)).toBe(1);
            const qr = await checkoutAs(users.w9, courses.main, "vietqr");

            expect(qr.kind).toBe("qr");
            expect(qr.orderId).not.toBe(card.orderId);
            expect(await pendingCount(users.w9, courses.main)).toBe(1);
            expect((await orderRow(card.orderId)).status).toBe("cancelled");
            const urls = calledCancel(calls).map((c) => c.url);
            expect(urls).toHaveLength(2);
            expect(urls.some((url) => url.includes("/v2/payment-requests/"))).toBe(true);
            expect(urls.some((url) => url.includes("/payment_intents/pi_test_"))).toBe(true);
        });

        it("a reused card order never creates a second PaymentIntent, even when the course title changed", async () => {
            setEnv(providerEnv());
            const secrets = {};
            const calls = stubFetch({
                "POST /payment_intents": () => {
                    const id = `pi_test_${next()}`;
                    return { id, client_secret: (secrets[id] = `pi_secret_${next()}`), status: "requires_payment_method" };
                },
                "GET /payment_intents/": (url) => {
                    const id = decodeURIComponent(url.split("/").pop());
                    return { id, client_secret: secrets[id], status: "requires_payment_method" };
                },
            });
            const first = await checkoutAs(users.w10, courses.retitle, "card");
            await sql(`UPDATE catalog.course SET title = $1 WHERE public_id = $2`, [`Renamed ${TAG}`, courses.retitle.publicId]);
            const again = await checkoutAs(users.w10, courses.retitle, "card");

            expect(again).toMatchObject({ kind: "card", orderId: first.orderId, clientSecret: first.clientSecret });
            expect(calls.filter((c) => c.method === "POST")).toHaveLength(1);
        });

        it("a pending payOS payment with no provider_ref is not closed by a switch", async () => {
            setEnv(providerEnv());
            const calls = switchStub();
            const old = await checkoutAs(users.w12, courses.main, "vietqr");
            await sql(`UPDATE commerce.payment SET provider_ref = NULL WHERE order_id = (SELECT id FROM commerce.orders WHERE public_id = $1)`, [old.orderId]);

            expect((await checkoutAs(users.w12, courses.main, "card")).kind).toBe("card");
            expect(calledCancel(calls)).toHaveLength(0);
            expect((await orderRow(old.orderId)).status).toBe("pending");
        });

        it("a pending payment older than 7 days is not touched by a switch", async () => {
            setEnv(providerEnv());
            const calls = switchStub();
            const old = await checkoutAs(users.w13, courses.main, "vietqr");
            await sql(`UPDATE commerce.payment SET created_at = now() - interval '8 days' WHERE order_id = (SELECT id FROM commerce.orders WHERE public_id = $1)`, [old.orderId]);

            await checkoutAs(users.w13, courses.main, "card");
            expect(calledCancel(calls)).toHaveLength(0);
            expect((await orderRow(old.orderId)).status).toBe("pending");
        });

        const setPrice = (name, amount) => sql(`UPDATE commerce.offer SET amount = $1 WHERE public_id = $2`, [amount, `ofr_${TAG}_${name}_m`]);

        it("price changed while a card order is open: the old PaymentIntent is cancelled and a new order is made at the new price", async () => {
            setEnv(providerEnv());
            const calls = switchStub();
            const old = await checkoutAs(users.w15, courses.reprice, "card");
            const ref = (await paymentOf(old.orderId)).provider_ref;
            await setPrice("reprice", 60000);

            const fresh = await checkoutAs(users.w15, courses.reprice, "card");
            expect(fresh).toMatchObject({ kind: "card", amountMinor: 60000, currency: "VND" });
            expect(fresh.orderId).not.toBe(old.orderId);
            expect(calledCancel(calls).map((c) => c.url)).toEqual([expect.stringContaining(`/payment_intents/${ref}/cancel`)]);
            expect((await orderRow(old.orderId)).status).toBe("cancelled");
            expect(await eventCount(`${ref}:reprice:cancelled`)).toBe(1);
            expect(await pendingCount(users.w15, courses.reprice)).toBe(1);
        });

        it("price changed while a payOS order is open: the link is cancelled and the new order has the new amount", async () => {
            setEnv(providerEnv());
            const calls = switchStub();
            const old = await checkoutAs(users.w16, courses.reprice2, "vietqr");
            await setPrice("reprice2", 70000);

            const fresh = await checkoutAs(users.w16, courses.reprice2, "vietqr");
            expect(fresh).toMatchObject({ kind: "qr", amountMinor: 70000 });
            expect(fresh.orderId).not.toBe(old.orderId);
            expect(calledCancel(calls)).toHaveLength(1);
            expect((await orderRow(old.orderId)).status).toBe("cancelled");
        });

        it("price changed but the old card order was already paid: ALREADY_OWNED and access is granted once", async () => {
            setEnv(providerEnv());
            let paid = false;
            const old = await (async () => {
                stubFetch(stripeCheckoutRoute());
                return checkoutAs(users.w17, courses.reprice3, "card");
            })();
            const ref = (await paymentOf(old.orderId)).provider_ref;
            await setPrice("reprice3", 60000);
            paid = true;
            stubFetch({
                "POST /payment_intents": () => { throw new Error("already succeeded"); },
                "GET /payment_intents/": () => ({ id: ref, status: paid ? "succeeded" : "requires_payment_method", amount_received: 50000 }),
            });

            await expect(checkoutAs(users.w17, courses.reprice3, "card")).rejects.toMatchObject({ code: "CD409" });
            expect(await activeEntitlementCount(old.orderId)).toBe(1);
            expect((await orderRow(old.orderId)).status).toBe("completed");
        });

        it("card checkout whose PaymentIntent is processing returns kind order", async () => {
            setEnv(providerEnv());
            stubFetch({ "POST /payment_intents": () => ({ id: `pi_test_${next()}`, client_secret: "pi_secret_proc", status: "processing" }) });
            expect(await checkoutAs(users.w14, courses.main, "card")).toEqual({ orderId: expect.any(String), kind: "order" });
        });

        it("a reused card order whose PaymentIntent is canceled returns kind order", async () => {
            setEnv(providerEnv());
            let status = "requires_payment_method";
            stubFetch({
                "POST /payment_intents": () => ({ id: "pi_test_gone", client_secret: "pi_secret_gone", status }),
                "GET /payment_intents/": () => ({ id: "pi_test_gone", client_secret: "pi_secret_gone", status }),
            });
            const first = await checkoutAs(users.w11, courses.main, "card");
            status = "canceled";
            expect(await checkoutAs(users.w11, courses.main, "card")).toEqual({ orderId: first.orderId, kind: "order" });
        });
    });

    describe("buyer cancels a pending order", () => {
        let canUser = 0;
        const freshUser = () => users[CAN_USERS[canUser++]];
        const cancel = (user, orderId) => commerceService.cancelOrder({ userId: user.publicId, orderId });
        const payosOk = { code: "00", desc: "success", data: {} };

        it("payOS: cancels the link, closes the order, and a new checkout makes a new order", async () => {
            setEnv(providerEnv());
            const user = freshUser();
            stubFetch(payosCheckoutRoute());
            const { orderId } = await checkoutAs(user, courses.main, "vietqr");
            const ref = (await paymentOf(orderId)).provider_ref;

            const calls = stubFetch({ "POST /cancel": payosOk, ...payosCheckoutRoute() });
            expect(await cancel(user, orderId)).toMatchObject({ id: orderId, status: "cancelled" });
            expect(calls.filter((c) => c.url.endsWith(`/v2/payment-requests/${ref}/cancel`))).toHaveLength(1);
            expect(await eventCount(`${ref}:user:cancelled`)).toBe(1);

            const again = await checkoutAs(user, courses.main, "vietqr");
            expect(again.orderId).not.toBe(orderId);
        });

        it("Stripe: cancels the PaymentIntent and closes the order", async () => {
            setEnv(providerEnv());
            const user = freshUser();
            stubFetch(stripeCheckoutRoute());
            const { orderId } = await checkoutAs(user, courses.main, "card");
            const calls = stubFetch({ "POST /payment_intents/": { status: "canceled" } });
            expect(await cancel(user, orderId)).toMatchObject({ status: "cancelled" });
            expect(calls.filter((c) => c.url.endsWith("/cancel"))).toHaveLength(1);
        });

        it("money already arrived: the refused cancel syncs and answers the completed order", async () => {
            setEnv(providerEnv());
            const user = freshUser();
            stubFetch(payosCheckoutRoute());
            const { orderId } = await checkoutAs(user, courses.main, "vietqr");
            stubFetch({
                "POST /cancel": () => { throw new Error("already paid"); },
                "GET /v2/payment-requests/": { code: "00", desc: "success", data: { status: "PAID", amountPaid: 50000 } },
            });
            expect(await cancel(user, orderId)).toMatchObject({ status: "completed" });
            expect(await activeEntitlementCount(orderId)).toBe(1);
        });

        it("provider down: 502 PROVIDER_UNAVAILABLE and the order stays pending", async () => {
            setEnv(providerEnv());
            const user = freshUser();
            stubFetch(payosCheckoutRoute());
            const { orderId } = await checkoutAs(user, courses.main, "vietqr");
            stubFetch({
                "POST /cancel": () => { throw new Error("down"); },
                "GET /v2/payment-requests/": () => { throw new Error("down"); },
            });
            await expect(cancel(user, orderId)).rejects.toMatchObject({ status: 502, errorCode: "PROVIDER_UNAVAILABLE" });
            expect((await orderRow(orderId)).status).toBe("pending");
        });

        it("another user's order is 404; cancelling twice answers the cancelled order", async () => {
            setEnv(providerEnv());
            const user = freshUser();
            stubFetch(payosCheckoutRoute());
            const { orderId } = await checkoutAs(user, courses.main, "vietqr");
            const calls = stubFetch({ "POST /cancel": payosOk });
            await expect(cancel(freshUser(), orderId)).rejects.toMatchObject({ status: 404 });
            expect(calls).toHaveLength(0);
            await cancel(user, orderId);
            expect(await cancel(user, orderId)).toMatchObject({ status: "cancelled" }); // idempotent, no second provider call
            expect(calls).toHaveLength(1);
        });
    });

    describe("sync (owner-triggered reconciliation)", () => {
        let syncUser = 0;
        const freshUser = () => users[SYNC_USERS[syncUser++]];

        /** Checks out as a fresh user; set `state.status` to the body the provider's status call returns (an Error is thrown). */
        async function setup(provider) {
            setEnv(providerEnv());
            const user = freshUser();
            const state = { status: null };
            stubFetch({
                ...payosCheckoutRoute(),
                ...stripeCheckoutRoute(),
                "GET /v2/payment-requests/": () => {
                    if (state.status instanceof Error) throw state.status;
                    return { code: "00", desc: "success", data: state.status };
                },
                "GET /payment_intents/": () => state.status,
            });
            const order = await checkoutAs(user, courses.main, provider === "payos" ? "vietqr" : "card");
            return { user, orderId: order.orderId, payment: await paymentOf(order.orderId), state };
        }
        const payosStatus = (status, amountPaid) => ({ status, amountPaid });
        const stripeStatus = (payment, over) => ({ id: payment.provider_ref, status: "succeeded", amount_received: Number(payment.amount_minor), ...over });
        const paidStatus = (provider, payment) => (provider === "payos" ? payosStatus("PAID", Number(payment.amount_minor)) : stripeStatus(payment));
        const webhookPaid = (provider, payment) => (provider === "payos" ? payosWebhook(payosPaid(payment)) : stripeWebhook(stripeCompleted(payment)));
        const sync = (user, orderId) => commerceService.syncOrder({ userId: user.publicId, orderId });

        describe.each(["payos", "stripe"])("%s", (provider) => {
            it("paid without a webhook grants through sync", async () => {
                const { user, orderId, payment, state } = await setup(provider);
                state.status = paidStatus(provider, payment);
                expect((await sync(user, orderId)).status).toBe("completed");
                expect(await activeEntitlementCount(orderId)).toBe(1);
            });

            it("webhook then sync: already_applied, one entitlement", async () => {
                const { user, orderId, payment, state } = await setup(provider);
                expect((await webhookPaid(provider, payment)).body.result).toBe("granted");
                state.status = paidStatus(provider, payment);
                expect(await commerceService.syncPayment({ payment_id: payment.public_id, provider, provider_ref: payment.provider_ref, currency: payment.currency, amount_minor: payment.amount_minor }))
                    .toMatchObject({ result: "already_applied" });
                expect((await sync(user, orderId)).status).toBe("completed");
                expect(await activeEntitlementCount(orderId)).toBe(1);
            });

            it("concurrent webhook and sync grant exactly one entitlement", async () => {
                const { user, orderId, payment, state } = await setup(provider);
                state.status = paidStatus(provider, payment);
                await Promise.all([webhookPaid(provider, payment), sync(user, orderId)]);
                expect(await activeEntitlementCount(orderId)).toBe(1);
                expect((await orderRow(orderId)).status).toBe("completed");
            });

            it("closed with amountPaid 0 cancels the order", async () => {
                const { user, orderId, payment, state } = await setup(provider);
                state.status = provider === "payos" ? payosStatus("EXPIRED", 0) : stripeStatus(payment, { status: "canceled", amount_received: 0 });
                expect((await sync(user, orderId)).status).toBe("cancelled");
                expect(await activeEntitlementCount(orderId)).toBe(0);
            });

            it("pending (and unknown statuses) changes nothing", async () => {
                const { user, orderId, payment, state } = await setup(provider);
                const statuses = provider === "payos"
                    ? [payosStatus("PENDING", 0), payosStatus("SOMETHING_NEW", 0)]
                    : [stripeStatus(payment, { status: "requires_payment_method", amount_received: 0 }), stripeStatus(payment, { status: "weird", amount_received: 0 })];
                for (const status of statuses) {
                    state.status = status;
                    expect((await sync(user, orderId)).status).toBe("pending");
                }
                expect(Number((await one(`SELECT COUNT(*)::int AS n FROM commerce.payment_event WHERE event_id LIKE $1`, [`${payment.provider_ref}:sync:%`])).n)).toBe(0);
                expect((await one(`SELECT status FROM commerce.payment WHERE public_id = $1`, [payment.public_id])).status).toBe("pending");
            });
        });

        it("closed with amountPaid > 0 flags underpaid_refund_required and grants nothing", async () => {
            const { user, orderId, payment, state } = await setup("payos");
            state.status = payosStatus("EXPIRED", 1000);
            expect(await sync(user, orderId)).toMatchObject({ status: "failed", failureReason: "underpaid_refund_required" });
            expect(await activeEntitlementCount(orderId)).toBe(0);
            expect(await one(`SELECT status, failure_code FROM commerce.payment WHERE public_id = $1`, [payment.public_id])).toMatchObject({ status: "failed", failure_code: "underpaid" });
        });

        it("failed with money received flags underpaid_refund_required and grants nothing", async () => {
            const { user, orderId, payment, state } = await setup("payos");
            state.status = payosStatus("FAILED", 1000);
            expect(await sync(user, orderId)).toMatchObject({ status: "failed", failureReason: "underpaid_refund_required" });
            expect(await activeEntitlementCount(orderId)).toBe(0);
            expect(await one(`SELECT status, failure_code FROM commerce.payment WHERE public_id = $1`, [payment.public_id])).toMatchObject({ status: "failed", failure_code: "underpaid" });
        });

        it("failed closes the order as failed", async () => {
            const { user, orderId, payment, state } = await setup("payos");
            state.status = payosStatus("FAILED", 0);
            expect((await sync(user, orderId)).status).toBe("failed");
            expect((await one(`SELECT status FROM commerce.payment WHERE public_id = $1`, [payment.public_id])).status).toBe("failed");
            expect(await activeEntitlementCount(orderId)).toBe(0);
        });

        it("two partial transfers: each webhook amount_mismatch, sync on paid grants", async () => {
            const { user, orderId, payment, state } = await setup("payos");
            const half = Number(payment.amount_minor) / 2;
            expect((await payosWebhook(payosPaid(payment, { amount: half }))).body.result).toBe("amount_mismatch");
            expect((await payosWebhook(payosPaid(payment, { amount: half }))).body.result).toBe("amount_mismatch");
            expect(await activeEntitlementCount(orderId)).toBe(0);
            state.status = paidStatus("payos", payment);
            expect((await sync(user, orderId)).status).toBe("completed");
            expect(await activeEntitlementCount(orderId)).toBe(1);
        });

        it("paid after the order row expired still grants", async () => {
            const { user, orderId, payment, state } = await setup("payos");
            await sql(`UPDATE commerce.orders SET status = 'expired' WHERE public_id = $1`, [orderId]);
            state.status = paidStatus("payos", payment);
            expect((await sync(user, orderId)).status).toBe("completed");
            expect(await activeEntitlementCount(orderId)).toBe(1);
        });

        it("a provider error leaves the order unchanged and still returns it", async () => {
            const { user, orderId, state } = await setup("payos");
            state.status = new Error("boom");
            expect(await sync(user, orderId)).toMatchObject({ id: orderId, status: "pending" });
        });

        it("another user's order is a 404", async () => {
            const { orderId } = await setup("payos");
            await expect(sync(freshUser(), orderId)).rejects.toMatchObject({ status: 404 });
        });

        describe("retry after a failed createCheckout reuses the order and attaches a new link", () => {
            async function retried() {
                setEnv(providerEnv());
                const user = freshUser();
                const idempotencyKey = key();
                const input = { userId: user.publicId, courseId: courses.main.publicId, idempotencyKey, method: "vietqr" };
                stubFetch({ "POST /v2/payment-requests": { code: "20", desc: "error", data: null } });
                const first = await commerceService.checkout(input).catch((error) => error);
                expect(first).toMatchObject({ status: 502 });
                const failedOrder = (await one(`SELECT public_id FROM commerce.orders WHERE user_id = $1`, [user.id])).public_id;

                const state = { status: null };
                stubFetch({ ...payosCheckoutRoute(), "GET /v2/payment-requests/": () => ({ code: "00", desc: "success", data: state.status }) });
                const retry = await commerceService.checkout(input);
                expect(retry.orderId).toBe(failedOrder);
                const payment = await paymentOf(retry.orderId);
                expect(payment.provider_ref).toBeTruthy();
                return { user, orderId: retry.orderId, payment, state };
            }

            it("paid on the retry link grants", async () => {
                const { user, orderId, payment, state } = await retried();
                state.status = paidStatus("payos", payment);
                expect((await sync(user, orderId)).status).toBe("completed");
                expect(await activeEntitlementCount(orderId)).toBe(1);
                // the earlier checkout_failed mark does not outlive the grant
                expect(await one(`SELECT failure_reason, failed_at FROM commerce.orders WHERE public_id = $1`, [orderId])).toMatchObject({ failure_reason: null, failed_at: null });
            });

            it("closed with money received on the retry link is flagged underpaid_refund_required", async () => {
                const { user, orderId, state } = await retried();
                state.status = payosStatus("EXPIRED", 1000);
                expect(await sync(user, orderId)).toMatchObject({ status: "failed", failureReason: "underpaid_refund_required" });
                expect(await activeEntitlementCount(orderId)).toBe(0);
            });
        });

        it("paid with more than the price grants once and a second sync leaves it granted", async () => {
            const { user, orderId, payment, state } = await setup("payos");
            state.status = payosStatus("PAID", Number(payment.amount_minor) + 1000);
            expect((await sync(user, orderId)).status).toBe("completed");
            expect((await sync(user, orderId)).status).toBe("completed");
            expect(await activeEntitlementCount(orderId)).toBe(1);
        });

        it("paid with less than the price is flagged underpaid_refund_required and grants nothing", async () => {
            const { user, orderId, payment, state } = await setup("payos");
            state.status = payosStatus("PAID", Number(payment.amount_minor) - 1000);
            expect(await sync(user, orderId)).toMatchObject({ status: "failed", failureReason: "underpaid_refund_required" });
            expect(await activeEntitlementCount(orderId)).toBe(0);
        });

        it("completing a flagged order clears underpaid_refund_required but never already_owned_refund_required", async () => {
            const { user, orderId, payment, state } = await setup("payos");
            state.status = payosStatus("EXPIRED", 1000);
            expect((await sync(user, orderId)).failureReason).toBe("underpaid_refund_required");
            expect((await payosWebhook(payosPaid(payment))).body.result).toBe("granted");
            expect(await one(`SELECT status, failure_reason, failed_at FROM commerce.orders WHERE public_id = $1`, [orderId])).toMatchObject({ status: "completed", failure_reason: null, failed_at: null });
            // already_owned keeps its flag: covered by the both-methods test above (asserts failure_reason after the webhook).
        });

        it("a throw after a granted event still clears underpaid_refund_required", async () => {
            const { user, orderId, payment, state } = await setup("payos");
            state.status = payosStatus("EXPIRED", 1000);
            expect((await sync(user, orderId)).failureReason).toBe("underpaid_refund_required");
            const pusher = await import("@/lib/pusher");
            const spy = vi.spyOn(pusher, "publishToUser").mockRejectedValue(new Error("realtime down"));
            try {
                await payosWebhook(payosPaid(payment)).catch(() => { });
            } finally {
                spy.mockRestore();
            }
            expect(await one(`SELECT status, failure_reason FROM commerce.orders WHERE public_id = $1`, [orderId])).toMatchObject({ status: "completed", failure_reason: null });
        });
    });

    describe("hourly reconcile", () => {
        let recUser = 0;
        const freshUser = () => users[REC_USERS[recUser++]];
        const stripePaid = (payment) => ({ id: payment.provider_ref, status: "succeeded", amount_received: Number(payment.amount_minor) });
        const payosPaidStatus = (payment) => ({ status: "PAID", amountPaid: Number(payment.amount_minor) });

        /** Pending order for a fresh user; `statuses` maps provider_ref -> provider status body (Error is thrown). */
        async function pending(method) {
            const user = freshUser();
            const order = await checkoutAs(user, courses.main, method);
            return { user, orderId: order.orderId, payment: await paymentOf(order.orderId) };
        }
        function stubStatus(statuses) {
            return stubFetch({
                ...payosCheckoutRoute(),
                ...stripeCheckoutRoute(),
                "GET /v2/payment-requests/": (url) => {
                    const body = statuses[url.split("/").pop()];
                    if (body instanceof Error) throw body;
                    return { code: "00", desc: "success", data: body ?? { status: "PENDING", amountPaid: 0 } };
                },
                "GET /payment_intents/": (url) => statuses[url.split("/").pop()] ?? { status: "requires_payment_method" },
            });
        }
        // The shared test DB may hold other pending payments; only count ours via the returned totals being >= ours.

        it("grants paid orders nobody opened, for both providers", async () => {
            setEnv(providerEnv());
            stubFetch({ ...payosCheckoutRoute(), ...stripeCheckoutRoute() });
            const a = await pending("vietqr");
            const b = await pending("card");
            stubStatus({ [a.payment.provider_ref]: payosPaidStatus(a.payment), [b.payment.provider_ref]: stripePaid(b.payment) });
            const out = await commerceService.reconcilePayments({ limit: 1000 });
            expect(out.changed).toBeGreaterThanOrEqual(2);
            expect(await activeEntitlementCount(a.orderId)).toBe(1);
            expect(await activeEntitlementCount(b.orderId)).toBe(1);
        });

        it("one failing payment does not stop the others", async () => {
            setEnv(providerEnv());
            stubFetch({ ...payosCheckoutRoute() });
            const bad = await pending("vietqr");
            const good = await pending("vietqr");
            // Only our two rows are considered: park every other pending payment outside the 7-day window is not possible, so assert on rows.
            stubStatus({ [bad.payment.provider_ref]: new Error("boom"), [good.payment.provider_ref]: payosPaidStatus(good.payment) });
            const out = await commerceService.reconcilePayments({ limit: 1000 });
            expect(out.failed).toBeGreaterThanOrEqual(1);
            expect(await activeEntitlementCount(good.orderId)).toBe(1);
            expect(await activeEntitlementCount(bad.orderId)).toBe(0);
        });

        it("skips settled payments, payments without provider_ref and payments older than 7 days", async () => {
            setEnv(providerEnv());
            stubFetch({ ...payosCheckoutRoute() });
            const settled = await pending("vietqr");
            const noRef = await pending("vietqr");
            const old = await pending("vietqr");
            await sql(`UPDATE commerce.payment SET status = 'succeeded' WHERE public_id = $1`, [settled.payment.public_id]);
            await sql(`UPDATE commerce.payment SET provider_ref = NULL WHERE public_id = $1`, [noRef.payment.public_id]);
            await sql(`UPDATE commerce.payment SET created_at = now() - interval '8 days' WHERE public_id = $1`, [old.payment.public_id]);
            const rows = (await commerceDb.listReconcilablePayments({ providers: ["payos"], limit: 10000 })).rows.map((r) => r.payment_id);
            expect(rows).not.toContain(settled.payment.public_id);
            expect(rows).not.toContain(noRef.payment.public_id);
            expect(rows).not.toContain(old.payment.public_id);
        });

        it("includes a recent checkout_failed payment and drops one older than 3 hours", async () => {
            setEnv(providerEnv());
            stubFetch({ ...payosCheckoutRoute() });
            const recent = await pending("vietqr");
            const stale = await pending("vietqr");
            await sql(`UPDATE commerce.payment SET status = 'failed', failure_code = 'checkout_failed' WHERE public_id = ANY($1)`, [[recent.payment.public_id, stale.payment.public_id]]);
            await sql(`UPDATE commerce.payment SET updated_at = now() - interval '4 hours' WHERE public_id = $1`, [stale.payment.public_id]);
            const rows = (await commerceDb.listReconcilablePayments({ providers: ["payos"], limit: 10000 })).rows.map((r) => r.payment_id);
            expect(rows).toContain(recent.payment.public_id);
            expect(rows).not.toContain(stale.payment.public_id);
        });

        it("does nothing when no sync provider is enabled", async () => {
            setEnv({ ...providerEnv(), PAYOS_CLIENT_ID: undefined, PAYOS_API_KEY: undefined, PAYOS_CHECKSUM_KEY: undefined, STRIPE_SECRET_KEY: undefined, STRIPE_WEBHOOK_SECRET: undefined });
            const calls = stubFetch({});
            expect(await commerceService.reconcilePayments()).toEqual({ checked: 0, changed: 0, failed: 0 });
            expect(calls).toHaveLength(0);
        });
    });

    describe("admin money refunds", () => {
        let refUser = 0;
        const freshUser = () => users[REF_USERS[refUser++]];
        const refund = (orderId, extra = {}) =>
            adminService.refundOrder({ actor: { id: users.adm.id }, orderId, reason: "test refund", transferReference: "FT-1234", ip: "127.0.0.1", ...extra });
        const auditOf = (orderId, action = "order.refund") =>
            one(`SELECT reason, after FROM identity.audit_log WHERE target_id = $1 AND action = $2 ORDER BY id DESC LIMIT 1`, [orderId, action]);
        const paymentStatus = async (orderId) => (await one(`SELECT p.status FROM commerce.payment p JOIN commerce.orders o ON o.id = p.order_id WHERE o.public_id = $1`, [orderId])).status;
        const payosStatusBody = (status, amountPaid) => ({ code: "00", desc: "success", data: { status, amountPaid } });

        /** A completed payOS order. */
        async function paidPayos() {
            setEnv(providerEnv());
            stubFetch(payosCheckoutRoute());
            const user = freshUser();
            const { orderId } = await checkoutAs(user, courses.main, "vietqr");
            const payment = await paymentOf(orderId);
            await payosWebhook(payosPaid(payment));
            return { user, orderId, payment };
        }
        /** A completed Stripe order; `refundBody` is the Refunds API answer. */
        async function paidStripe(refundBody) {
            setEnv(providerEnv());
            const user = freshUser();
            stubFetch(stripeCheckoutRoute());
            const { orderId } = await checkoutAs(user, courses.main, "card");
            const payment = await paymentOf(orderId);
            await stripeWebhook(stripeCompleted(payment));
            const calls = stubFetch({
                "POST /refunds": refundBody,
            });
            return { user, orderId, payment, calls };
        }

        describe("refund quote", () => {
            const quote = (orderId) => adminService.getRefundQuote({ actor: { id: users.adm.id }, orderId });

            it("payOS: the amount payOS received, not the price (underpaid)", async () => {
                const { orderId, payment } = await paidPayos();
                const calls = stubFetch({ "GET /v2/payment-requests/": payosStatusBody("PAID", Number(payment.amount_minor) - 1000) });
                expect(await quote(orderId)).toEqual({ provider: "payos", method: "manual", amountReceived: Number(payment.amount_minor) - 1000, currency: "VND" });
                expect(calls).toHaveLength(1);
            });

            it("payOS unreachable: 502 PROVIDER_UNAVAILABLE", async () => {
                const { orderId } = await paidPayos();
                stubFetch({ "GET /v2/payment-requests/": () => { throw new Error("down"); } });
                await expect(quote(orderId)).rejects.toMatchObject({ status: 502, errorCode: "PROVIDER_UNAVAILABLE" });
            });

            it("Stripe: the order amount, without calling Stripe", async () => {
                const { orderId, payment, calls } = await paidStripe({});
                expect(await quote(orderId)).toEqual({ provider: "stripe", method: "stripe", amountReceived: Number(payment.amount_minor), currency: "VND" });
                expect(calls).toHaveLength(0);
            });

            it("points order: null amount; unknown order: 404", async () => {
                const user = freshUser();
                const id = `ord_${crypto.randomBytes(16).toString("hex")}`;
                await sql(`INSERT INTO commerce.orders (public_id, user_id, status) VALUES ($1, $2, 'completed')`, [id, user.id]);
                expect(await quote(id)).toEqual({ provider: "points", method: "points", amountReceived: null, currency: null });
                await expect(quote(`ord_${"0".repeat(32)}`)).rejects.toMatchObject({ status: 404 });
            });
        });

        it("payOS: refunds a completed order, revokes access, audit has the transfer reference", async () => {
            const { orderId, payment } = await paidPayos();
            const calls = stubFetch({ "GET /v2/payment-requests/": payosStatusBody("PAID", Number(payment.amount_minor)) });
            expect(await refund(orderId)).toMatchObject({ orderId, status: "refunded", amountRefunded: Number(payment.amount_minor) });
            expect(calls).toHaveLength(1);
            expect(await activeEntitlementCount(orderId)).toBe(0);
            expect((await orderRow(orderId)).status).toBe("refunded");
            expect(await paymentStatus(orderId)).toBe("refunded");
            expect((await auditOf(orderId)).after).toMatchObject({ status: "refunded", amountRefunded: Number(payment.amount_minor), currency: "VND", transferReference: "FT-1234", revoked: 1 });
        });

        it("payOS: a second refund is 409; amountPaid 0 is 409 NOTHING_RECEIVED; payOS down is 502 with no change", async () => {
            const { orderId, payment } = await paidPayos();
            stubFetch({ "GET /v2/payment-requests/": payosStatusBody("PAID", Number(payment.amount_minor)) });
            await refund(orderId);
            await expect(refund(orderId)).rejects.toMatchObject({ status: 409, errorCode: "ORDER_NOT_REFUNDABLE" });

            const zero = await paidPayos();
            stubFetch({ "GET /v2/payment-requests/": payosStatusBody("PAID", 0) });
            await expect(refund(zero.orderId)).rejects.toMatchObject({ status: 409, errorCode: "NOTHING_RECEIVED" });

            const down = await paidPayos();
            stubFetch({ "GET /v2/payment-requests/": new Response("{}", { status: 500 }) });
            await expect(refund(down.orderId)).rejects.toMatchObject({ status: 502, errorCode: "PROVIDER_UNAVAILABLE" });
            for (const o of [zero, down]) {
                expect(await activeEntitlementCount(o.orderId)).toBe(1);
                expect((await orderRow(o.orderId)).status).toBe("completed");
            }
        });

        it("payOS needs a transferReference (422) before anything is called", async () => {
            const { orderId } = await paidPayos();
            const calls = stubFetch({});
            await expect(refund(orderId, { transferReference: undefined })).rejects.toMatchObject({ status: 422, errorCode: "TRANSFER_REFERENCE_REQUIRED" });
            expect(calls).toHaveLength(0);
        });

        it("mock: refunds the order amount without asking a provider", async () => {
            const { orderId, payment } = await paidPayos();
            await sql(`UPDATE commerce.payment SET provider = 'mock' WHERE public_id = $1`, [payment.public_id]);
            const calls = stubFetch({});
            expect(await refund(orderId)).toMatchObject({ status: "refunded", amountRefunded: Number(payment.amount_minor) });
            expect(calls).toHaveLength(0);
            expect(await activeEntitlementCount(orderId)).toBe(0);
        });

        it("payOS: refunds an underpaid order with amountRefunded = amountPaid and revokes nothing", async () => {
            setEnv(providerEnv());
            stubFetch(payosCheckoutRoute());
            const user = freshUser();
            const { orderId } = await checkoutAs(user, courses.main, "vietqr");
            stubFetch({ "GET /v2/payment-requests/": payosStatusBody("EXPIRED", 1000) });
            await commerceService.syncOrder({ userId: user.publicId, orderId });
            expect((await orderRow(orderId)).failure_reason).toBe("underpaid_refund_required");

            expect(await refund(orderId)).toMatchObject({ status: "refunded", amountRefunded: 1000 });
            expect(await activeEntitlementCount(orderId)).toBe(0);
            expect((await auditOf(orderId)).after).toMatchObject({ amountRefunded: 1000, revoked: 0 });
            expect(await paymentStatus(orderId)).toBe("refunded");
        });

        it("Stripe: refund succeeded marks refunded at once; the later charge.refunded webhook is ignored_out_of_order", async () => {
            const { orderId, payment, calls } = await paidStripe({ id: "re_ok", status: "succeeded", amount: 50000 });
            expect(await refund(orderId, { transferReference: undefined })).toMatchObject({ status: "refunded", amountRefunded: 50000 });
            expect(calls.find((c) => c.method === "POST").init.headers["Idempotency-Key"]).toBe(`refund:${orderId}`);
            expect(await activeEntitlementCount(orderId)).toBe(0);
            expect((await auditOf(orderId)).after).toMatchObject({ amountRefunded: 50000, stripeRefundId: "re_ok", revoked: 1 });

            stubFetch({ "GET /payment_intents/": { id: "pi_refund", metadata: { paymentId: payment.public_id } } });
            const res = await stripeWebhook({ id: `evt_${next()}`, type: "charge.refunded", data: { object: { payment_intent: "pi_refund", refunded: true } } });
            expect(res).toMatchObject({ status: 200, body: { result: "ignored_out_of_order" } });
        });

        it("Stripe: refund pending returns pending, keeps access, and charge.refunded later revokes it", async () => {
            const { orderId, payment } = await paidStripe({ id: "re_p", status: "pending", amount: 50000 });
            expect(await refund(orderId, { transferReference: undefined })).toMatchObject({ orderId, status: "pending" });
            expect(await activeEntitlementCount(orderId)).toBe(1);
            expect((await orderRow(orderId)).status).toBe("completed");
            expect(await auditOf(orderId, "order.refund_requested")).toBeTruthy();

            stubFetch({ "GET /payment_intents/": { id: "pi_refund", metadata: { paymentId: payment.public_id } } });
            const res = await stripeWebhook({ id: `evt_${next()}`, type: "charge.refunded", data: { object: { payment_intent: "pi_refund", refunded: true } } });
            expect(res).toMatchObject({ body: { result: "revoked" } });
            expect(await activeEntitlementCount(orderId)).toBe(0);
        });

        it("Stripe: refund failed is 502 REFUND_FAILED with no change; transferReference is not required", async () => {
            const bodies = [
                { id: "re_f", status: "failed", amount: 50000 },
                { id: "re_c", status: "canceled", amount: 50000 },
                { id: "re_x", status: "weird", amount: 50000 },
                { id: "re_y", status: "succeeded", amount: "50000" },
            ];
            for (const body of bodies) {
                const { orderId } = await paidStripe(body);
                await expect(refund(orderId, { transferReference: undefined })).rejects.toMatchObject({ status: 502, errorCode: "REFUND_FAILED" });
                expect(await activeEntitlementCount(orderId)).toBe(1);
                expect((await orderRow(orderId)).status).toBe("completed");
            }
        });

        it("already_owned_refund_required refunds without touching the entitlement from the other source", async () => {
            setEnv(providerEnv());
            stubFetch({ ...payosCheckoutRoute(), ...stripeCheckoutRoute() });
            const user = freshUser();
            const viaPayos = await checkoutAs(user, courses.both, "vietqr");
            const viaStripe = await checkoutAs(user, courses.both, "card");
            await payosWebhook(payosPaid(await paymentOf(viaPayos.orderId)));
            await stripeWebhook(stripeCompleted(await paymentOf(viaStripe.orderId)));
            expect((await orderRow(viaStripe.orderId)).failure_reason).toBe("already_owned_refund_required");

            stubFetch({ "POST /refunds": { id: "re_dup", status: "succeeded", amount: 50000 } });
            expect(await refund(viaStripe.orderId)).toMatchObject({ status: "refunded" });
            expect((await orderRow(viaStripe.orderId)).status).toBe("refunded");
            expect(await activeEntitlementCount(viaPayos.orderId)).toBe(1);
        });

        it("an order that became legitimate during the refund is 409 ORDER_CHANGED and keeps its access", async () => {
            setEnv(providerEnv());
            stubFetch(payosCheckoutRoute());
            const { orderId } = await checkoutAs(freshUser(), courses.main, "vietqr");
            const payment = await paymentOf(orderId);
            stubFetch({ "GET /v2/payment-requests/": payosStatusBody("EXPIRED", 1000) });
            await commerceService.syncOrder({ userId: users[REF_USERS[refUser - 1]].publicId, orderId });
            expect((await orderRow(orderId)).failure_reason).toBe("underpaid_refund_required");

            // The full payment arrives while payOS is being asked.
            stubFetch({
                "GET /v2/payment-requests/": async () => {
                    await payosWebhook(payosPaid(payment));
                    await commerceService.syncOrder({ userId: users[REF_USERS[refUser - 1]].publicId, orderId });
                    return payosStatusBody("EXPIRED", 1000);
                },
            });
            await sql(`UPDATE commerce.payment SET status = 'pending', failure_code = NULL WHERE public_id = $1`, [payment.public_id]);
            await expect(refund(orderId)).rejects.toMatchObject({ status: 409, errorCode: "ORDER_CHANGED" });
            expect((await orderRow(orderId)).status).toBe("completed");
            expect(await activeEntitlementCount(orderId)).toBe(1);
            expect(await auditOf(orderId)).toBeFalsy();
        });

        it("Stripe: refund succeeded after charge.refunded already refunded the order is a success audited via webhook", async () => {
            const { orderId, payment } = await paidStripe({ id: "re_race", status: "succeeded", amount: 50000 });
            stubFetch({
                "POST /refunds": async () => {
                    stubFetch({ "GET /payment_intents/": { id: "pi_refund", metadata: { paymentId: payment.public_id } } });
                    await stripeWebhook({ id: `evt_${next()}`, type: "charge.refunded", data: { object: { payment_intent: "pi_refund", refunded: true } } });
                    return { id: "re_race", status: "succeeded", amount: 50000 };
                },
            });
            expect(await refund(orderId, { transferReference: undefined })).toMatchObject({ status: "refunded", amountRefunded: 50000 });
            expect((await auditOf(orderId)).after).toMatchObject({ stripeRefundId: "re_race", revoked: 0, via: "webhook", amountRefunded: 50000 });
            expect(await activeEntitlementCount(orderId)).toBe(0);
        });

        it("a pending order with nothing flagged is 409", async () => {
            setEnv(providerEnv());
            stubFetch(payosCheckoutRoute());
            const { orderId } = await checkoutAs(freshUser(), courses.main, "vietqr");
            const calls = stubFetch({});
            await expect(refund(orderId)).rejects.toMatchObject({ status: 409, errorCode: "ORDER_NOT_REFUNDABLE" });
            expect(calls).toHaveLength(0);
        });
    });
});

describe("refund quote route", () => {
    it("GET needs admin.read and order.refund, like the POST", async () => {
        const { readFileSync } = await import("node:fs");
        const source = readFileSync("app/api/admin/orders/[id]/refund/route.js", "utf8");
        expect(source).toMatch(/export const GET/);
        expect(source.match(/requirePermission\(userId, \["admin\.read", "order\.refund"\]\)/g)).toHaveLength(2);
        expect(source.match(/requireRecentAuth/g)).toHaveLength(2); // import + the POST only
    });
});

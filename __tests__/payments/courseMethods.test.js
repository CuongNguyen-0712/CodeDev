import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// An in-memory cache that stores JSON, like Redis: what is cached is never the live object.
const store = new Map();
vi.mock("@/lib/cache", () => ({
    redis: {
        remember: async (key, _ttl, loader) => {
            if (store.has(key)) return JSON.parse(store.get(key));
            const value = await loader();
            if (value != null) store.set(key, JSON.stringify(value));
            return value;
        },
    },
}));
const getCourseDetails = vi.fn();
vi.mock("@/db/course.db", () => ({ courseDb: { getCourseDetails: (a) => getCourseDetails(a), getCourseViewerState: async () => ({ rows: [{ owned: false }] }) } }));
vi.mock("@/db/exists.db", () => ({ existsDb: {} }));
vi.mock("@/lib/pusher", () => ({ publish: vi.fn(), publishToUser: vi.fn() }));
vi.mock("@/lib/pageCache", () => ({ revalidateCoursePage: vi.fn() }));
vi.mock("@/services/challenge.service", () => ({ challengeService: {} }));
vi.mock("@/services/courseRating.service", () => ({ ratePromptFor: vi.fn() }));
vi.mock("@/services/notification.service", () => ({ notificationService: {} }));

const KEYS = ["PAYMENT_METHODS", "PAYMENT_PROVIDER", "PAYMENT_MOCK_WEBHOOK_SECRET", "STRIPE_SECRET_KEY", "STRIPE_WEBHOOK_SECRET", "APP_ENV"];
const original = {};
const row = (amountMinor) => ({ id: "c1", offers: { money: { amountMinor, currency: "VND" }, points: null } });
const methodsOf = async (user) => (await (await import("@/services/course.service")).courseService.getDetails({ courseId: "c1", locale: "en", userId: user })).offers.money.methods;

beforeEach(() => {
    store.clear();
    for (const k of KEYS) original[k] = process.env[k];
    Object.assign(process.env, {
        PAYMENT_PROVIDER: "mock", PAYMENT_MOCK_WEBHOOK_SECRET: "m".repeat(20),
        STRIPE_SECRET_KEY: "sk_test_abc", STRIPE_WEBHOOK_SECRET: "whsec_x", APP_ENV: "development",
    });
    delete process.env.PAYMENT_METHODS;
});
afterEach(() => {
    for (const k of KEYS) {
        if (original[k] === undefined) delete process.env[k];
        else process.env[k] = original[k];
    }
});

describe("course details carry the enabled payment methods", () => {
    it("default: vietqr only", async () => {
        getCourseDetails.mockResolvedValue({ rows: [row(149000)] });
        expect(await methodsOf()).toEqual(["vietqr"]);
    });

    it("vietqr,card: both at 15000 and above, card dropped below", async () => {
        process.env.PAYMENT_METHODS = "vietqr,card";
        getCourseDetails.mockResolvedValue({ rows: [row(15000)] });
        expect(await methodsOf()).toEqual(["vietqr", "card"]);
        store.clear();
        getCourseDetails.mockResolvedValue({ rows: [row(14999)] });
        expect(await methodsOf()).toEqual(["vietqr"]);
    });

    it("vietqr is offered only for VND", async () => {
        process.env.PAYMENT_METHODS = "vietqr,card";
        const { getAvailableMethods } = await import("@/services/payments");
        expect(getAvailableMethods({ amountMinor: 20000, currency: "VND" })).toEqual(["vietqr", "card"]);
        expect(getAvailableMethods({ amountMinor: 20000, currency: "USD" })).toEqual(["card"]);
    });

    it("a cached row still follows a changed PAYMENT_METHODS, for guests and signed-in users", async () => {
        getCourseDetails.mockResolvedValue({ rows: [row(149000)] });
        expect(await methodsOf()).toEqual(["vietqr"]);
        process.env.PAYMENT_METHODS = "card";
        expect(await methodsOf()).toEqual(["card"]);
        expect(await methodsOf("u1")).toEqual(["card"]);
        expect(getCourseDetails).toHaveBeenCalledTimes(1); // second and third reads came from the cache
        expect(JSON.stringify([...store.values()])).not.toContain("methods");
    });

    it("a course without a money offer is returned unchanged", async () => {
        getCourseDetails.mockResolvedValue({ rows: [{ id: "c2", offers: { money: null, points: { amount: 5 } } }] });
        const { courseService } = await import("@/services/course.service");
        expect((await courseService.getDetails({ courseId: "c2", locale: "en" })).offers.money).toBeNull();
    });
});

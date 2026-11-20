// Course caches per locale (multilingual spec 6.4, Review Focus 3): a vi read and an en read of the
// same course never share a Redis entry, and dropping a course's cache drops every locale's copy.
import { beforeEach, describe, expect, it, vi } from "vitest";

// A Map stands in for Redis, so a wrong key really returns the other locale's value.
const store = new Map();
const redis = {
    get: vi.fn(async (key) => store.get(key) ?? null),
    incr: vi.fn(async (key) => {
        store.set(key, (Number(store.get(key)) || 0) + 1);
        return store.get(key);
    }),
    remember: vi.fn(async (key, _ttl, loader) => {
        if (!store.has(key)) store.set(key, await loader());
        return store.get(key);
    }),
    del: vi.fn(async (...keys) => keys.flat().filter(Boolean).forEach((key) => store.delete(key))),
};
vi.mock("@/lib/cache", () => ({ redis }));

const titleFor = (locale) => (locale === "vi" ? "Khóa học" : "A course");
const courseDb = {
    getCourseDetails: vi.fn(async ({ courseId, locale }) => ({ rows: [{ id: courseId, title: titleFor(locale), is_translated: locale === "vi" }] })),
    getCourseList: vi.fn(async ({ locale }) => ({ rowCount: 1, rows: [{ id: "c1", title: titleFor(locale) }] })),
    getCourseFilterOptions: vi.fn(async (locale) => ({ rows: [{ kind: "category", id: 1, name: titleFor(locale), courses: 1 }] })),
    postRegister: vi.fn(async () => ({ rowCount: 1, rows: [{}] })),
};
vi.mock("@/db/course.db", () => ({ courseDb }));

const userDb = {
    getCourseProgress: vi.fn(async ({ locale }) => ({ rowCount: 1, rows: [{ course_id: "1", title: titleFor(locale) }] })),
    getLearningProgress: vi.fn(async ({ locale }) => ({ rows: [{ learning_progress: { title: titleFor(locale) } }] })),
    getOverview: vi.fn(async (_userId, locale) => ({ rows: [{ data: { title: titleFor(locale) } }] })),
};
vi.mock("@/db/user.db", () => ({ userDb }));

const onboardingDb = {
    getLearnerProfile: vi.fn(async () => ({ rows: [{}] })),
    getRecommendationCandidates: vi.fn(async (locale) => ({ rows: [{ id: "c1", title: titleFor(locale) }] })),
};
vi.mock("@/db/onboarding.db", () => ({ onboardingDb }));

const courseRatingDb = {
    state: vi.fn(async () => ({ course_id: "7", user_id: "42", enrolled: true, completed: 2, total: 10, ratings: [], breakdown: [] })),
    insertVote: vi.fn(async () => true),
};
vi.mock("@/db/courseRating.db", () => ({ courseRatingDb }));

const adminRatingDb = {
    summary: vi.fn(async () => ({ course_id: "7" })),
    lock: vi.fn(async () => ({ user_id: "42", is_hidden: false, milestones: [20] })),
    setHidden: vi.fn(async () => {}),
};
vi.mock("@/db/adminRating.db", () => ({ adminRatingDb }));
vi.mock("@/db/adminCatalog.db", () => ({
    CATALOG_KINDS: { category: { coded: false } },
    adminCatalogDb: { create: vi.fn(async () => ({ id: 1 })) },
}));
vi.mock("@/db/admin.db", () => ({ adminDb: { audit: vi.fn(async () => {}) } }));
vi.mock("@/lib/dbTransaction", () => ({ withTransaction: (work) => work({}) }));
vi.mock("@/lib/pusher", () => ({ publish: vi.fn(), publishToUser: vi.fn() }));
vi.mock("@/services/notification.service", () => ({ notificationService: { notify: vi.fn(), notifyCourse: vi.fn(), notifyRewards: vi.fn() } }));
vi.mock("@/services/challenge.service", () => ({ challengeService: { sanitizeLearningProgress: (value) => value } }));

const { cacheKeys } = await import("@/lib/cacheKeys");
const { courseService } = await import("@/services/course.service");
const { userService } = await import("@/services/user.service");
const { recommendationService } = await import("@/services/recommendation.service");
const { dropCatalogCaches } = await import("@/services/admin.service");
const { adminCatalogService } = await import("@/services/adminCatalog.service");
const { adminRatingService } = await import("@/services/adminRating.service");
const { courseRatingService } = await import("@/services/courseRating.service");

const rememberedKeys = () => redis.remember.mock.calls.map(([key]) => key);
const deletedKeys = () => redis.del.mock.calls.flatMap((args) => args.flat());

const COURSE_KEYS = ["cache:course:c1:en:details", "cache:course:c1:vi:details"];
const FILTER_KEYS = ["cache:course:filters:en", "cache:course:filters:vi"];
const CANDIDATE_KEYS = ["cache:course:recommendation-candidates:en", "cache:course:recommendation-candidates:vi"];

beforeEach(() => {
    store.clear();
    vi.clearAllMocks();
});

describe("cache keys per locale", () => {
    it("put the locale in the key and list every locale's key", () => {
        expect(cacheKeys.courseDetailsPublic("c1", "vi")).toBe("cache:course:c1:vi:details");
        expect(cacheKeys.courseFilterOptions("vi")).toBe("cache:course:filters:vi");
        expect(cacheKeys.recommendationCandidates("vi")).toBe("cache:course:recommendation-candidates:vi");
        expect(cacheKeys.userLearningProgress("u", 3, "c1", "vi")).toBe("cache:user:u:v3:progress:c1:vi");
        expect(cacheKeys.userOverview("u", 3, "vi")).toBe("cache:user:u:v3:overview:vi");
        expect(cacheKeys.courseDetailsAllLocales("c1")).toEqual(COURSE_KEYS);
        expect(cacheKeys.courseFilterOptionsAllLocales()).toEqual(FILTER_KEYS);
        expect(cacheKeys.recommendationCandidatesAllLocales()).toEqual(CANDIDATE_KEYS);
    });
});

describe("reads: vi then en never return the other locale", () => {
    it("course details", async () => {
        expect((await courseService.getDetails({ courseId: "c1", locale: "vi" })).title).toBe("Khóa học");
        expect((await courseService.getDetails({ courseId: "c1", locale: "en" })).title).toBe("A course");
        expect((await courseService.getDetails({ courseId: "c1", locale: "vi" })).title).toBe("Khóa học");
        expect(rememberedKeys().slice(0, 2)).toEqual(["cache:course:c1:vi:details", "cache:course:c1:en:details"]);
        expect(courseDb.getCourseDetails).toHaveBeenCalledTimes(2);
    });

    it("no locale reads the English entry", async () => {
        await courseService.getDetails({ courseId: "c1" });
        expect(rememberedKeys()).toEqual(["cache:course:c1:en:details"]);
    });

    it("the catalog list, for guests and for signed-in users", async () => {
        expect((await courseService.getList({ locale: "vi" })).data[0].title).toBe("Khóa học");
        expect((await courseService.getList({ locale: "en" })).data[0].title).toBe("A course");
        expect((await courseService.getList({ userId: "u", locale: "vi" })).data[0].title).toBe("Khóa học");
        expect((await courseService.getList({ userId: "u", locale: "en" })).data[0].title).toBe("A course");
        expect(new Set(rememberedKeys()).size).toBe(4);
        // The locale lives in the hash only: no ":vi" suffix on list keys.
        expect(rememberedKeys().every((key) => !key.endsWith(":vi") && !key.endsWith(":en"))).toBe(true);
    });

    it("filter options", async () => {
        expect((await courseService.getFilterOptions("vi")).categories[0].name).toBe("Khóa học");
        expect((await courseService.getFilterOptions("en")).categories[0].name).toBe("A course");
        expect(rememberedKeys()).toEqual(["cache:course:filters:vi", "cache:course:filters:en"]);
    });

    it("my learning list and the learning outline", async () => {
        expect((await userService.getCourseProgress({ userId: "u", locale: "vi" })).data[0].title).toBe("Khóa học");
        expect((await userService.getCourseProgress({ userId: "u", locale: "en" })).data[0].title).toBe("A course");
        expect((await userService.getLearningProgress({ userId: "u", courseId: "c1", locale: "vi" })).title).toBe("Khóa học");
        expect((await userService.getLearningProgress({ userId: "u", courseId: "c1", locale: "en" })).title).toBe("A course");
        expect(new Set(rememberedKeys()).size).toBe(4);
    });

    it("the home overview", async () => {
        expect((await userService.getOverview("u", "vi")).title).toBe("Khóa học");
        expect((await userService.getOverview("u", "en")).title).toBe("A course");
        expect((await userService.getOverview("u")).title).toBe("A course");
        expect(rememberedKeys()).toEqual(["cache:user:u:v0:overview:vi", "cache:user:u:v0:overview:en", "cache:user:u:v0:overview:en"]);
    });

    it("recommendation candidates", async () => {
        await recommendationService.getForUser({ userId: "u", locale: "vi" });
        await recommendationService.getForUser({ userId: "u", locale: "en" });
        expect(rememberedKeys()).toEqual([CANDIDATE_KEYS[1], CANDIDATE_KEYS[0]]);
        expect(onboardingDb.getRecommendationCandidates.mock.calls).toEqual([["vi"], ["en"]]);
    });
});

describe("invalidation drops every locale", () => {
    it("enrolling drops the course page of every locale", async () => {
        await courseService.getDetails({ courseId: "c1", locale: "vi" });
        await courseService.getDetails({ courseId: "c1", locale: "en" });
        await courseService.postRegister({ userId: "u", courseId: "c1" });
        expect(deletedKeys()).toEqual(expect.arrayContaining(COURSE_KEYS));
        expect(store.has(COURSE_KEYS[0]) || store.has(COURSE_KEYS[1])).toBe(false);
    });

    it("an admin course edit drops details, filters and candidates of every locale", async () => {
        await dropCatalogCaches("c1");
        expect(deletedKeys()).toEqual(expect.arrayContaining([...COURSE_KEYS, ...FILTER_KEYS, ...CANDIDATE_KEYS, "cache:course:stats"]));
    });

    it("a catalog edit drops filters and candidates of every locale", async () => {
        await adminCatalogService.create({ actor: { id: 1 }, kind: "category", name: "X", reason: "r" });
        expect(deletedKeys()).toEqual(expect.arrayContaining([...FILTER_KEYS, ...CANDIDATE_KEYS]));
    });

    it("hiding a rating drops the course page of every locale", async () => {
        await adminRatingService.setHidden({ actor: { id: 1 }, courseId: "c1", userId: "u", hidden: true, reason: "spam" });
        expect(deletedKeys()).toEqual(expect.arrayContaining(COURSE_KEYS));
    });

    it("a learner's rating drops the course page of every locale", async () => {
        await courseRatingService.rate({ userId: "u", courseId: "c1", stars: 4 });
        expect(deletedKeys()).toEqual(expect.arrayContaining(COURSE_KEYS));
    });
});

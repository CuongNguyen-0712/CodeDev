// The locale of course reads travels as ?locale= (multilingual spec 6.3 API): routes accept only a
// supported locale and read anything else as en; clients always send the page's locale.
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/session", () => ({ getAuthSession: vi.fn(async () => null), requireAuthSession: vi.fn(async () => ({ user: { id: "u1" } })) }));
vi.mock("@/lib/rateLimit", () => ({ rateLimiters: {} }));

const courseService = {
    getDetails: vi.fn(async () => ({})),
    getList: vi.fn(async () => ({ data: [] })),
    getFilterOptions: vi.fn(async () => ({})),
};
vi.mock("@/services/course.service", () => ({ courseService }));
const userService = { getCourseProgress: vi.fn(async () => ({})), getLearningProgress: vi.fn(async () => ({})), getOverview: vi.fn(async () => ({})) };
vi.mock("@/services/user.service", () => ({ userService }));
const recommendationService = { getForUser: vi.fn(async () => []) };
vi.mock("@/services/recommendation.service", () => ({ recommendationService }));

const get = vi.fn(async () => ({ data: {} }));
vi.mock("@/clients/api.client", () => ({ apiClient: { get: (...args) => get(...args) } }));

const routes = {
    details: () => import("@/app/api/course/course-details/route"),
    list: () => import("@/app/api/course/courses/route"),
    filters: () => import("@/app/api/course/filters/route"),
    progress: () => import("@/app/api/user/course-progress/route"),
    outline: () => import("@/app/api/user/learning-progress/route"),
    overview: () => import("@/app/api/user/overview/route"),
    recommendations: () => import("@/app/api/recommendations/route"),
};
const call = async (name, path) => (await routes[name]()).GET(new Request(`http://localhost${path}`));

beforeEach(() => vi.clearAllMocks());

describe("routes read ?locale=", () => {
    it.each([
        ["vi", "vi"],
        ["en", "en"],
        ["xx", "en"],
        ["VI", "en"],
        ["", "en"],
    ])("?locale=%s reads %s", async (given, expected) => {
        await call("details", `/api/course/course-details?courseId=c1&locale=${given}`);
        await call("list", `/api/course/courses?locale=${given}`);
        await call("filters", `/api/course/filters?locale=${given}`);
        await call("progress", `/api/user/course-progress?locale=${given}`);
        await call("outline", `/api/user/learning-progress?courseId=c1&locale=${given}`);
        await call("overview", `/api/user/overview?locale=${given}`);
        await call("recommendations", `/api/recommendations?locale=${given}`);

        expect(courseService.getDetails).toHaveBeenCalledWith(expect.objectContaining({ courseId: "c1", locale: expected }));
        expect(courseService.getList).toHaveBeenCalledWith(expect.objectContaining({ locale: expected }));
        expect(courseService.getFilterOptions).toHaveBeenCalledWith(expected);
        expect(userService.getCourseProgress).toHaveBeenCalledWith(expect.objectContaining({ locale: expected }));
        expect(userService.getLearningProgress).toHaveBeenCalledWith(expect.objectContaining({ courseId: "c1", locale: expected }));
        expect(userService.getOverview).toHaveBeenCalledWith("u1", expected);
        expect(recommendationService.getForUser).toHaveBeenCalledWith(expect.objectContaining({ locale: expected }));
    });

    it("no ?locale= reads en (never the cookie or Accept-Language)", async () => {
        const req = new Request("http://localhost/api/course/course-details?courseId=c1", {
            headers: { cookie: "NEXT_LOCALE=vi", "accept-language": "vi" },
        });
        await (await routes.details()).GET(req);
        expect(courseService.getDetails).toHaveBeenCalledWith(expect.objectContaining({ locale: "en" }));
    });
});

describe("clients send the locale", () => {
    it("course details, list and filters", async () => {
        const { courseClient } = await import("@/clients/course.client");
        await courseClient.getDetails("c1", { locale: "vi" });
        await courseClient.getList({ q: "x" }, { locale: "vi" });
        await courseClient.getFilters({ locale: "vi" });
        expect(get.mock.calls).toEqual([
            ["/course/course-details", { params: { courseId: "c1", locale: "vi" } }],
            ["/course/courses", { params: { q: "x", locale: "vi" } }],
            ["/course/filters", { params: { locale: "vi" } }],
        ]);
    });

    it("my learning, the learning outline, the home overview and recommendations", async () => {
        const { userClient } = await import("@/clients/user.client");
        const { onboardingClient } = await import("@/clients/premium.client");
        await userClient.getCourseProgress({ q: "x" }, { locale: "vi" });
        await userClient.getLearningProgress({ courseId: "c1" }, { locale: "vi" });
        await userClient.getOverview({ locale: "vi" });
        await onboardingClient.getRecommendations(6, { locale: "vi" });
        expect(get.mock.calls).toEqual([
            ["/user/course-progress", { params: { q: "x", locale: "vi" } }],
            ["/user/learning-progress", { params: { courseId: "c1", locale: "vi" } }],
            ["/user/overview", { params: { locale: "vi" } }],
            ["/recommendations", { params: { limit: 6, locale: "vi" } }],
        ]);
    });

    it("query keys carry the locale, under the old prefixes", async () => {
        const { courseQueries } = await import("@/queries/course.query");
        const { userQueries } = await import("@/queries/user.query");
        const { onboardingQueries } = await import("@/queries/premium.query");
        const { courseKeys } = await import("@/keys/course.keys");
        const { userKeys } = await import("@/keys/user.keys");
        const { onboardingKeys } = await import("@/keys/onboarding.keys");

        expect(courseQueries.details("c1", "en").queryKey).toEqual([...courseKeys.details("c1"), "en"]);
        expect(courseQueries.details("c1", "vi").queryKey).toEqual([...courseKeys.details("c1"), "vi"]);
        expect(courseQueries.list({ q: "x" }, { locale: "vi" }).queryKey).toEqual([...courseKeys.list({ q: "x" }), "vi"]);
        expect(courseQueries.filters("vi").queryKey).toEqual([...courseKeys.filters(), "vi"]);
        expect(userQueries.courseProgress("authenticated", { q: "x" }, "vi").queryKey).toEqual([...userKeys.courseProgressList({ q: "x" }), "vi"]);
        expect(userQueries.learningProgress("authenticated", "c1", "vi").queryKey).toEqual([...userKeys.learningProgress("c1"), "vi"]);
        expect(userQueries.overview("authenticated", "vi").queryKey).toEqual([...userKeys.overview(), "vi"]);
        expect(onboardingQueries.recommendations("authenticated", 6, "vi").queryKey).toEqual([...onboardingKeys.recommendations(6), "vi"]);

        await courseQueries.details("c1", "vi").queryFn();
        await courseQueries.list({}, { locale: "vi" }).queryFn({ pageParam: null });
        expect(get.mock.calls.map(([, options]) => options.params.locale)).toEqual(["vi", "vi"]);
    });
});

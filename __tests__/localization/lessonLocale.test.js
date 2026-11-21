// The lesson body routes read ?locale= (multilingual spec 6.3): the page locale picks which CMS
// document is served; access is still checked per lesson by the DB, never from cookies.
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/session", () => ({ requireAuthSession: vi.fn(async () => ({ user: { id: "u1" } })), getAuthSession: vi.fn(async () => ({ user: { id: "u1" } })) }));
vi.mock("@/lib/rateLimit", () => ({ rateLimiters: {} }));

const courseService = { getLearning: vi.fn(async ({ locale }) => ({ source: `doc-${locale}` })) };
vi.mock("@/services/course.service", () => ({ courseService }));

const getLessonContent = vi.fn(async (source) => ({ title: source, environmentSetup: { starterAssetKey: `lessons/${source}/starter.zip` } }));
vi.mock("@/lib/lessonContent", () => ({ getLessonContent: (...args) => getLessonContent(...args), isLessonAssetKey: (key) => typeof key === "string" && key.startsWith("lessons/") }));
const getDownloadUrl = vi.fn(async (key) => `https://s3.test/${key}`);
vi.mock("@/lib/s3", () => ({ s3: { getDownloadUrl: (...args) => getDownloadUrl(...args) }, buckets: { public: "pub" } }));

const get = vi.fn(async () => ({ data: {} }));
vi.mock("@/clients/api.client", () => ({ apiClient: { get: (...args) => get(...args) } }));

const learning = async (query, init) => (await import("@/app/api/course/learning/route")).GET(new Request(`http://localhost/api/course/learning?lessonId=l1${query}`, init));
const starter = async (query) => (await import("@/app/api/course/lesson-starter/route")).GET(new Request(`http://localhost/api/course/lesson-starter?lessonId=l1${query}`));

beforeEach(() => vi.clearAllMocks());

describe("learning route", () => {
    it.each([["vi", "vi"], ["en", "en"], ["xx", "en"], ["", "en"]])("?locale=%s reads %s and serves the returned source", async (given, expected) => {
        const res = await learning(`&locale=${given}`);
        expect(courseService.getLearning).toHaveBeenCalledWith(expect.objectContaining({ lessonId: "l1", locale: expected }));
        expect(getLessonContent).toHaveBeenCalledWith(`doc-${expected}`);
        expect((await res.json()).data).toMatchObject({ title: `doc-${expected}` });
    });

    it("never reads the cookie or Accept-Language", async () => {
        await learning("", { headers: { cookie: "NEXT_LOCALE=vi", "accept-language": "vi" } });
        expect(courseService.getLearning).toHaveBeenCalledWith(expect.objectContaining({ locale: "en" }));
    });

    it("serves the English body when the translated document is missing or unpublished", async () => {
        getLessonContent.mockResolvedValueOnce(null);
        const res = await learning("&locale=vi");
        expect(courseService.getLearning).toHaveBeenLastCalledWith(expect.objectContaining({ lessonId: "l1", locale: "en" }));
        expect(getLessonContent).toHaveBeenLastCalledWith("doc-en");
        expect((await res.json()).data).toMatchObject({ title: "doc-en" });
    });

    it("a missing English body is still a 404, without a second read", async () => {
        getLessonContent.mockResolvedValueOnce(null);
        const res = await learning("&locale=en");
        expect(res.status).toBe(404);
        expect(courseService.getLearning).toHaveBeenCalledTimes(1);
    });
});

describe("lesson-starter route", () => {
    it("takes the starter of the document chosen by the locale", async () => {
        const res = await starter("&locale=vi");
        expect(courseService.getLearning).toHaveBeenCalledWith(expect.objectContaining({ lessonId: "l1", locale: "vi" }));
        expect(getDownloadUrl.mock.calls[0][0]).toBe("lessons/doc-vi/starter.zip");
        expect(res.headers.get("location")).toBe("https://s3.test/lessons/doc-vi/starter.zip");
    });

    it("uses the English document's starter when the translated document is missing", async () => {
        getLessonContent.mockResolvedValueOnce(null);
        const res = await starter("&locale=vi");
        expect(res.headers.get("location")).toBe("https://s3.test/lessons/doc-en/starter.zip");
    });

    it("an unknown locale reads en", async () => {
        await starter("&locale=xx");
        expect(courseService.getLearning).toHaveBeenCalledWith(expect.objectContaining({ locale: "en" }));
    });
});

describe("client and query key", () => {
    it("client sends the locale; keys differ per locale under the old prefix", async () => {
        const { courseClient } = await import("@/clients/course.client");
        const { courseQueries } = await import("@/queries/course.query");
        const { courseKeys } = await import("@/keys/course.keys");

        await courseClient.getLearning({ lessonId: "l1", locale: "vi" });
        expect(get).toHaveBeenCalledWith("/course/learning", { params: { lessonId: "l1", locale: "vi" } });

        const en = courseQueries.learning("l1", "en").queryKey;
        const vi = courseQueries.learning("l1", "vi").queryKey;
        expect(vi).toEqual([...courseKeys.learning("l1"), "vi"]);
        expect(en).not.toEqual(vi);

        await courseQueries.learning("l1", "vi").queryFn();
        expect(get).toHaveBeenLastCalledWith("/course/learning", { params: { lessonId: "l1", locale: "vi" } });
    });
});

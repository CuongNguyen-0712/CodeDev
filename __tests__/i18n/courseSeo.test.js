import { beforeEach, describe, expect, it, vi } from "vitest";

const getPublicCourse = vi.fn();
vi.mock("@/lib/cachedData", () => ({
    getPublicCourse: (...a) => getPublicCourse(...a),
    getPrerenderedCourseIds: async () => [],
    courseExists: async () => true,
}));

const ORIGIN = "http://localhost:3000";
const meta = async (locale) => (await import("@/app/[locale]/course/[id]/page")).generateMetadata({ params: Promise.resolve({ id: "crs_1", locale }) });
const course = (is_translated) => ({ title: "Intro", description: "About", is_translated });
const byLocale = (translated) => (id, locale) => Promise.resolve(locale === "vi" ? course(translated) : course(false));

beforeEach(() => getPublicCourse.mockReset());

describe("course page SEO", () => {
    it("indexes a translated /vi course with its own canonical and hreflang", async () => {
        getPublicCourse.mockImplementation(byLocale(true));
        const m = await meta("vi");
        expect(m.robots).toMatchObject({ index: true });
        expect(m.alternates.canonical).toBe(`${ORIGIN}/vi/course/crs_1`);
        expect(m.alternates.languages).toEqual({
            en: `${ORIGIN}/course/crs_1`, vi: `${ORIGIN}/vi/course/crs_1`, "x-default": `${ORIGIN}/course/crs_1`,
        });
    });

    it("leaves an untranslated /vi course to the layout noindex, without alternates", async () => {
        getPublicCourse.mockImplementation(byLocale(false));
        const m = await meta("vi");
        expect(m.robots).toBeUndefined();
        expect(m.alternates).toBeUndefined();
    });

    it("points the English page back at the vi one only when it is translated", async () => {
        getPublicCourse.mockImplementation(byLocale(true));
        expect((await meta("en")).alternates.languages.vi).toBe(`${ORIGIN}/vi/course/crs_1`);
        getPublicCourse.mockImplementation(byLocale(false));
        expect((await meta("en")).alternates).toBeUndefined();
    });
});

// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import { setTestLocale } from "@/__tests__/helpers/intl";

vi.mock("next/navigation", () => ({
    usePathname: () => "/course",
    useSearchParams: () => new URLSearchParams(),
    useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
}));
vi.mock("next-auth/react", () => ({ useSession: () => ({ status: "unauthenticated", data: null }) }));
vi.mock("@/contexts/appContext", () => ({ useApp: () => ({ showAlert: vi.fn() }) }));
vi.mock("@/router/useRouterActions", () => ({ useRouterActions: () => ({ navigate: vi.fn(), navigateBack: vi.fn() }) }));

// 36 matching courses so the count line is "36 khóa học"; the cards are not the point here.
const rows = Array.from({ length: 36 }, (_, i) => ({
    id: `c${i}`, title: `Course ${i}`, image: null, rating: null, modules: 2, lessons: 10, level: "advanced", access_model: "free",
    language_name: "TypeScript", language_logo: null, category_name: "Testing", is_registered: null,
}));
vi.mock("@/clients/course.client", () => ({
    courseClient: {
        getList: async () => ({ data: rows, hasMore: false, lastId: null }),
        getFilters: async () => ({ languages: [], categories: [], roles: [], industries: [], skills: [] }),
    },
}));

beforeAll(() => {
    window.matchMedia ??= () => ({ matches: false, addEventListener() { }, removeEventListener() { } });
    window.IntersectionObserver ??= class { observe() { } unobserve() { } disconnect() { } };
});

describe("course area strings in vi", () => {
    beforeEach(() => setTestLocale("vi"));
    afterEach(cleanup);

    it("renders the catalog title and the ICU course count", async () => {
        const { default: CoursePage } = await import("@/components/course/coursePage");
        const { TooltipProvider } = await import("@/components/shadcn/tooltip");
        render(
            <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
                <TooltipProvider><CoursePage /></TooltipProvider>
            </QueryClientProvider>
        );
        expect(screen.getByRole("heading", { name: "Khóa học lập trình" })).toBeTruthy();
        expect(await screen.findByText("36 khóa học")).toBeTruthy();
        // The level label on a card comes from the shared catalog namespace.
        expect((await screen.findAllByText("Nâng cao")).length).toBeGreaterThan(0);
    });

    it("builds the landing catalog sentence from one ICU message", async () => {
        const { default: IndexPage } = await import("@/components/index");
        render(<IndexPage stats={{ courses: 41, languages: 13, free_courses: 22, lessons: 452, coding_challenges: 365 }} courses={[]} />);
        expect(screen.getByText("Học lập trình qua từng bài tập")).toBeTruthy();
        expect(screen.getByText(/41 khóa học bằng 13 ngôn ngữ, trong đó 22 khóa miễn phí: 452 bài học và 365 bài tập lập trình\./)).toBeTruthy();
    });

    it("translates the course breadcrumb and the syllabus count", async () => {
        const { CourseContent, CourseTopBar } = await import("@/components/course/params/courseContent");
        const { TooltipProvider } = await import("@/components/shadcn/tooltip");
        const course = { id: "x", title: "Intro", level: "beginner", access_model: "free", rating: 4.5, reviews: 3, modules: [{ title: "One", lessons: [{ title: "L1", content_type: "video" }] }], lessons: 1, duration: 30 };
        render(
            <QueryClientProvider client={new QueryClient()}>
                <TooltipProvider>
                    <CourseTopBar title="Intro" />
                    <CourseContent course={course} courseId="x" />
                </TooltipProvider>
            </QueryClientProvider>
        );
        expect(screen.getAllByText("Khóa học").length).toBeGreaterThan(0);
        expect(screen.getByText("1 chương · 1 bài học")).toBeTruthy();
        expect(screen.getByText("Chương 1")).toBeTruthy();
        // A rated course: tooltip text comes from a real key, not the key path.
        expect(document.querySelector('[title="Đánh giá 4.5 trên 5"]')).toBeTruthy();
    });
});

describe("untranslated course notice", () => {
    afterEach(cleanup);

    const renderCourse = async (locale, isTranslated) => {
        setTestLocale(locale);
        const { CourseContent } = await import("@/components/course/params/courseContent");
        const { TooltipProvider } = await import("@/components/shadcn/tooltip");
        const course = { id: "x", title: "Intro", level: "beginner", access_model: "free", modules: [], lessons: 0, is_translated: isTranslated };
        render(
            <QueryClientProvider client={new QueryClient()}>
                <TooltipProvider><CourseContent course={course} courseId="x" /></TooltipProvider>
            </QueryClientProvider>
        );
    };

    it("shows on /vi when the course has no published translation", async () => {
        await renderCourse("vi", false);
        expect(screen.getByRole("note").textContent).toBe("Khóa học này chưa có bản tiếng Việt.");
    });

    it("stays hidden for a translated course, and in English", async () => {
        await renderCourse("vi", true);
        expect(screen.queryByText("Khóa học này chưa có bản tiếng Việt.")).toBeNull();
        cleanup();
        await renderCourse("en", false);
        expect(screen.queryByText("This course is not available in Vietnamese yet.")).toBeNull();
    });
});

describe("course page metadata", () => {
    it("titles /course in Vietnamese", async () => {
        const { generateMetadata } = await import("@/app/[locale]/(shell)/course/page");
        const meta = await generateMetadata({ params: Promise.resolve({ locale: "vi" }) });
        expect(meta.title).toBe("Khóa học lập trình theo ngôn ngữ và trình độ | CodeDev");
    });
});

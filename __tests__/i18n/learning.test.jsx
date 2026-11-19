// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

import { setTestLocale } from "@/__tests__/helpers/intl";
import { TooltipProvider } from "@/components/shadcn/tooltip";

const course = { id: "c1", title: "Node", status: "in_progress", level: "beginner", lessons: 8, progress: 1 };
const study = {
    id: "c1",
    title: "Node",
    modules: [{ id: "m1", title: "Basics", lessons: [{ id: "l1", title: "Intro", status: "completed", challenges: [] }] }],
};

vi.mock("next/navigation", () => ({
    useSearchParams: () => new URLSearchParams(),
    useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
    usePathname: () => "/learning",
}));
vi.mock("next-auth/react", () => ({ useSession: () => ({ status: "authenticated", data: {} }) }));
vi.mock("@tanstack/react-query", () => ({
    useInfiniteQuery: () => ({ data: { pages: [{ data: [course] }] }, isLoading: false, hasNextPage: false, isFetching: false }),
    useQuery: (key) => (key === "study"
        ? { data: study, isLoading: false, isError: false, refetch: vi.fn() }
        : key === "overview"
            ? { data: { courses: { in_progress: [1], enrolled: [], completed: [] } } }
            : { data: null, isLoading: false }),
    useQueryClient: () => ({}),
}));
vi.mock("@/queries/user.query", () => ({
    userQueries: { courseProgress: () => ({}), overview: () => "overview", learningProgress: () => "study", me: () => ({}) },
}));
vi.mock("@/queries/course.query", () => ({ courseQueries: { learning: () => "lesson" } }));
vi.mock("@/hooks/useListQueryState", () => ({
    useListQueryState: () => ({ search: "", filter: {}, params: {}, isFiltered: false, setSearch: vi.fn(), setFilter: vi.fn(), reset: vi.fn() }),
}));
vi.mock("@/hooks/useInfiniteScroll", () => ({ default: () => ({ setRef: vi.fn() }) }));
vi.mock("@/hooks/useViewport", () => ({ default: () => ({ width: 1440 }) }));
vi.mock("@/components/ui/searchBar", () => ({ default: () => null }));
vi.mock("@/components/ui/level", () => ({ LevelPointsChip: () => null, announceRewards: vi.fn() }));
vi.mock("@/components/ui/notificationCenter", () => ({ default: () => null }));
vi.mock("@/components/auth/signedIn", () => ({ SignedIn: () => null }));
vi.mock("@/router/useRouterActions", () => ({ useRouterActions: () => ({ navigate: vi.fn() }) }));
vi.mock("@/actions/course.actions", () => ({ recordLessonVisitAction: vi.fn() }));
vi.mock("@/lib/actionResult", () => ({ callWithAuthRetry: () => Promise.resolve() }));
vi.mock("@/contexts/appContext", () => ({ useApp: () => ({ showAlert: vi.fn() }) }));
vi.mock("@/mutations/course.mutation", () => {
    const mutation = () => ({ isPending: false, mutateAsync: vi.fn() });
    return { useCourseWithdraw: mutation, useCourseFavorite: mutation, useCourseUnfavorite: mutation, useCourseSubmitLesson: mutation };
});
vi.mock("@/components/learning/[id]/lessons", () => ({ default: () => null }));

const { default: LearningPage } = await import("@/components/learning/learningPage");
const { default: StudyingPage } = await import("@/components/learning/[id]/studyingPage");

describe("learning strings in vi", () => {
    beforeEach(() => setTestLocale("vi"));
    afterEach(cleanup);

    it("list shows the title, summary and row labels", () => {
        render(<LearningPage viewerId="u1" />);
        expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Góc học tập của tôi");
        expect(screen.getByText("1 đang học")).toBeTruthy();
        expect(screen.getByText("1 khóa học")).toBeTruthy();
        expect(screen.getByText("Tiếp tục")).toBeTruthy();
    });

    it("syllabus shows chapter and lesson progress", () => {
        render(<TooltipProvider><StudyingPage params={{ id: "c1" }} /></TooltipProvider>);
        expect(screen.getByText("Chương trình học")).toBeTruthy();
        expect(screen.getByText("1/1 bài học")).toBeTruthy();
    });
});

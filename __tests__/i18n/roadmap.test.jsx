// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

import { setTestLocale } from "@/__tests__/helpers/intl";

vi.mock("next/navigation", () => ({
    usePathname: () => "/roadmap/r1",
    useSearchParams: () => new URLSearchParams(),
    useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
}));
vi.mock("next-auth/react", () => ({ useSession: () => ({ status: "unauthenticated", data: null }) }));
vi.mock("@/contexts/appContext", () => ({ useApp: () => ({ showAlert: vi.fn() }) }));
vi.mock("@/router/useRouterActions", () => ({ useRouterActions: () => ({ navigate: vi.fn(), navigateBack: vi.fn() }) }));

const roadmap = {
    id: "r1", title: "Frontend", description: "From the DB", level: "beginner", allRoadmaps: [],
    nodes: [
        { id: "n1", title: "HTML", order_index: 1, courses: [{ id: "c1", title: "HTML 101", priority: 0, lessons: 10, progress: 0 }] },
        { id: "n2", title: "CSS", order_index: 2, courses: [] },
    ],
};

beforeAll(() => {
    window.matchMedia ??= () => ({ matches: false, addEventListener() { }, removeEventListener() { } });
});

describe("roadmap, help strings in vi", () => {
    beforeEach(() => setTestLocale("vi"));
    afterEach(cleanup);

    it("renders the detail page headings and the ICU step label", async () => {
        const { default: RoadmapDetailsPage } = await import("@/components/roadmap/[id]/roadmapDetailsPage");
        const { TooltipProvider } = await import("@/components/shadcn/tooltip");
        render(<TooltipProvider><RoadmapDetailsPage params={{ id: "r1" }} initialData={roadmap} /></TooltipProvider>);

        expect(screen.getByText("Lộ trình học")).toBeTruthy();
        expect(screen.getAllByText(/Bước 1/).length).toBeGreaterThan(0);
        expect(screen.getByText("Frontend", { selector: "h1" })).toBeTruthy();
    });

    it("renders the help page with a translated first FAQ and the count", async () => {
        const { default: HelpPage } = await import("@/components/help/helpPage");
        render(<HelpPage />);

        expect(screen.getByText("Trung tâm trợ giúp")).toBeTruthy();
        expect(screen.getByText("Làm sao để bắt đầu một khóa học?")).toBeTruthy();
        expect(screen.getByText("8 / 8")).toBeTruthy();
    });

    it("finds FAQs when searching the vi challenge topic", async () => {
        const { default: HelpPage } = await import("@/components/help/helpPage");
        const { fireEvent } = await import("@testing-library/react");
        render(<HelpPage />);

        fireEvent.click(screen.getByRole("button", { name: "Thử thách" }));
        expect(screen.queryByText("Không có câu hỏi nào khớp")).toBeNull();
        expect(screen.getByText(/^[1-9]\d* \/ 8$/)).toBeTruthy();
    });

    it("renders the about catalog sentence with grouped numbers and the list", async () => {
        vi.doMock("@/components/index", () => ({ CourseShelf: ({ title }) => <h2>{title}</h2> }));
        const { default: AboutPage } = await import("@/components/about/aboutPage");
        render(<AboutPage stats={{ courses: 1200, free_courses: 5, lessons: 30, quizzes: 4 }} courses={[]} />);

        expect(screen.getByText("Cách bạn học lập trình trên CodeDev")).toBeTruthy();
        expect(screen.getByText(/Hiện danh mục có 1\.200 khóa học \(5 khóa miễn phí\) với 30 bài học, 4 bài trắc nghiệm\./)).toBeTruthy();
    });
});

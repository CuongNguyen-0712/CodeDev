// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

import { setTestLocale } from "@/__tests__/helpers/intl";
import { TooltipProvider } from "@/components/shadcn/tooltip";

const me = { username: "ann", name: "Ann", level: 2, exp: 150, points: 1234, email: "a@b.c", email_verified: true };
const overview = { summary: { total: 3, by_status: { in_progress: 1 } }, courses: { in_progress: [], completed: [], enrolled: [] }, languages: [] };

vi.mock("next-auth/react", () => ({ useSession: () => ({ status: "authenticated", data: { user: { id: "u1" } } }) }));
vi.mock("@tanstack/react-query", () => ({
    useQuery: (key) => ({ data: key === "me" ? me : key === "overview" ? overview : key === "privacy" ? { showProfile: true, showLearning: true } : undefined, isLoading: false, isError: false }),
    useInfiniteQuery: () => ({ data: { pages: [{ levels: [{ level: 1, title: "Newbie", minExp: 0 }], transactions: [{ id: 1, source: "lesson", amount: 10, createdAt: "2026-01-02T00:00:00Z" }], achievements: [], hintUsage: { passed: 2, noHint: 1, light: 1, assisted: 0, averageHints: 0.5, recentAssisted: [] } }] }, isLoading: false, isError: false, hasNextPage: false }),
}));
vi.mock("@/queries/user.query", () => ({ userQueries: { me: () => "me", overview: () => "overview", privacy: () => "privacy", ranks: () => "ranks", experience: () => "exp" } }));
vi.mock("@/components/ui/imageLightbox", () => ({ ImageLightbox: ({ children }) => <div>{children}</div> }));

const { default: ProfilePage } = await import("@/components/profile/profilePage");

describe("profile strings in vi", () => {
    beforeEach(() => setTestLocale("vi"));
    afterEach(cleanup);

    it("shows headings, stats, the formatted points and the EXP history", () => {
        render(<TooltipProvider><ProfilePage viewerId="u1" /></TooltipProvider>);
        expect(screen.getByText("Hoạt động khóa học")).toBeTruthy();
        expect(screen.getByText("Lịch sử EXP")).toBeTruthy();
        expect(screen.getByText("Sử dụng gợi ý")).toBeTruthy();
        expect(screen.getByText("1,2k")).toBeTruthy();
        expect(screen.getByText("2 bài tập lập trình đã vượt qua")).toBeTruthy();
        expect(screen.getByText("1 sự kiện")).toBeTruthy();
        expect(screen.getByText("Thành tựu và huy hiệu")).toBeTruthy();
    });
});

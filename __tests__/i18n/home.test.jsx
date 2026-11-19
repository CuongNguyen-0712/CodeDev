// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

import { setTestLocale } from "@/__tests__/helpers/intl";

const me = { name: "Ann", username: "ann", level: 3, levelTitle: "Learner", exp: 120, levelMinExp: 100, nextLevelMinExp: 300, points: 50 };
const overview = { courses: { in_progress: [{ id: "c1", title: "Node", progress: 1, total: 4 }], enrolled: [] }, summary: { total: 2, by_status: { in_progress: 1, enrolled: 1 } }, languages: [] };

vi.mock("next-auth/react", () => ({ useSession: () => ({ status: "authenticated", data: { user: { id: "u1" } } }) }));
vi.mock("@tanstack/react-query", () => ({
    useQuery: (key) => ({ data: key === "me" ? me : key === "overview" ? overview : key === "ranks" ? {} : { items: [] }, isLoading: false, isError: false, refetch: vi.fn() }),
}));
vi.mock("@/queries/user.query", () => ({ userQueries: { me: () => "me", overview: () => "overview", ranks: () => "ranks" } }));
vi.mock("@/queries/premium.query", () => ({ onboardingQueries: { recommendations: () => "rec", status: () => "onb" } }));
vi.mock("next/link", () => ({ default: ({ children, href }) => <a href={href}>{children}</a>, useLinkStatus: () => ({ pending: false }) }));
vi.mock("@/components/onboarding/recommendationCard", () => ({ RecommendationCard: () => null, RecommendationCardSkeleton: () => null }));

const { default: HomePage } = await import("@/components/home/homePage");

describe("home strings in vi", () => {
    beforeEach(() => setTestLocale("vi"));
    afterEach(cleanup);

    it("shows the welcome line, the level with its number and the translated status", () => {
        render(<HomePage viewerId="u1" />);
        expect(screen.getByText(/Chào mừng trở lại/)).toBeTruthy();
        expect(screen.getByText("Cấp 3")).toBeTruthy();
        expect(screen.getByText("Đang học")).toBeTruthy();
        expect(screen.queryByText("In progress")).toBeNull();
    });
});

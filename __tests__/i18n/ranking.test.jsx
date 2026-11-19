// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

import { setTestLocale } from "@/__tests__/helpers/intl";

const ranking = {
    isPublic: true,
    entries: [{ position: 1, score: 900, tier: 2, tierTitle: "Learner", user: { id: "u2", username: "bob" } }],
    me: { position: 5, score: 120, tier: 1, title: "Rookie", visible: true, user: { id: "u1", username: "ann" }, next: { title: "Learner", minScore: 240 }, toNext: 120, percent: 50 },
    tiers: [{ tier: 1, title: "Rookie", minScore: 0 }],
};

vi.mock("next-auth/react", () => ({ useSession: () => ({ status: "authenticated", data: { user: { id: "u1" } } }) }));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams("period=30d"), useRouter: () => ({ replace: vi.fn() }), usePathname: () => "/ranking" }));
vi.mock("@tanstack/react-query", () => ({ useQuery: () => ({ data: ranking, isLoading: false, isError: false, isFetching: false, refetch: vi.fn() }) }));
vi.mock("@/queries/user.query", () => ({ userQueries: { ranking: () => "ranking", ranks: () => "ranks" } }));

const { default: RankingPage } = await import("@/components/ranking/rankingPage");

describe("ranking strings in vi", () => {
    beforeEach(() => setTestLocale("vi"));
    afterEach(cleanup);

    it("shows the title, the period names and the points still needed", () => {
        render(<RankingPage viewerId="u1" />);
        expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Bảng xếp hạng");
        expect(screen.getAllByText("30 ngày qua").length).toBeGreaterThan(0);
        expect(screen.getAllByText("Còn 120 điểm để lên Learner").length).toBeGreaterThan(0);
    });
});

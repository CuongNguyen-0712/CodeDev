// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

import { setTestLocale } from "@/__tests__/helpers/intl";

const DATA = {
    catalog: { roles: [{ code: "backend", name: "Backend Developer", description: "APIs" }], industries: [], goals: [], levels: ["beginner"], languages: [] },
    status: { status: "in_progress", currentStep: "role", preferences: {} },
};

vi.mock("next/navigation", () => ({
    usePathname: () => "/onboarding",
    useSearchParams: () => new URLSearchParams(),
    useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
}));
vi.mock("next-auth/react", () => ({ useSession: () => ({ status: "authenticated", data: {} }) }));
vi.mock("@tanstack/react-query", () => ({ useQuery: (key) => ({ data: DATA[key], isLoading: false }) }));
vi.mock("@/queries/premium.query", () => ({
    onboardingQueries: { catalog: () => "catalog", status: () => "status", recommendations: () => "recommendations" },
}));
vi.mock("@/mutations/premium.mutation", () => {
    const mutation = () => ({ isPending: false, mutateAsync: vi.fn() });
    return { useCompleteOnboarding: mutation, useSaveOnboardingStep: mutation, useSkipOnboarding: mutation };
});
vi.mock("@/contexts/appContext", () => ({ useApp: () => ({ showAlert: vi.fn() }) }));

const item = {
    course: { id: "c1", title: "Node basics", level: "beginner", accessModel: "free", modules: 3, lessons: 1, duration: 90, rating: 4.5 },
    reasons: ["Suits your level 3", "Built for Backend Developers", "Popular with other learners"],
    cautions: [],
};

beforeAll(() => {
    globalThis.ResizeObserver ??= class { observe() { } unobserve() { } disconnect() { } };
});

describe("onboarding strings in vi", () => {
    beforeEach(() => setTestLocale("vi"));
    afterEach(cleanup);

    it("renders the first question with the ICU progress label", async () => {
        const { default: OnboardingPage } = await import("@/components/onboarding/onboardingPage");
        render(<OnboardingPage />);

        expect(screen.getByText("Câu hỏi 1/6")).toBeTruthy();
        expect(screen.getByText("Bạn hướng tới vai trò nào?")).toBeTruthy();
        expect(screen.getByText("Bỏ qua lúc này")).toBeTruthy();
    });

    it("translates the recommendation card, its reasons and its badges", async () => {
        const { RecommendationCard } = await import("@/components/onboarding/recommendationCard");
        render(<RecommendationCard item={item} />);

        expect(screen.getByText("Vì sao nên học khóa này")).toBeTruthy();
        expect(screen.getByText("Phù hợp với cấp 3 của bạn")).toBeTruthy();
        expect(screen.getByText("Dành cho Backend Developer")).toBeTruthy();
        expect(screen.getByText("Được nhiều người học yêu thích")).toBeTruthy();
        expect(screen.getByText("Miễn phí")).toBeTruthy();
        expect(screen.getByText("Cơ bản")).toBeTruthy();
        expect(screen.getByText(/chương/)).toBeTruthy();
    });
});

// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

import { createTranslator } from "next-intl";

import { setTestLocale, messagesFor } from "@/__tests__/helpers/intl";
import { normaliseProfile, rankCourses, scoreCourse } from "@/services/recommendation.service";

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

import { REASONS, translateReason } from "@/components/onboarding/recommendationCard";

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

// Drift guard: the sentences are produced by the real recommendation service, so rewording one there
// without updating translateReason makes this fail instead of silently showing English on /vi.
describe("recommendation reasons", () => {
    const course = (id, overrides = {}) => ({
        id, title: id, level: "intermediate", rating: 4, students: 10, language_id: 1, language_name: "JavaScript",
        skills: [], role_codes: [], industry_codes: [], goal_codes: [], prerequisites: [], roadmaps: [], ...overrides,
    });

    const produced = () => {
        const texts = new Set();
        const take = (reasons) => reasons.forEach((r) => texts.add(typeof r === "string" ? r : r.text));
        const base = {
            role_code: "dev", role_name: "Backend Developer", experience_level: "intermediate",
            role_skills: [{ code: "sql", name: "SQL", weight: 4 }], industry_codes: ["fin"], goal_codes: ["a", "b"],
            preferred_language_id: 1, enrolments: [], owned_course_ids: ["rich"],
        };
        const rich = course("rich", {
            role_codes: ["dev"], skills: [{ code: "sql", name: "SQL", weight: 4 }], industry_codes: ["fin"], goal_codes: ["a", "b"],
            prerequisites: [{ id: "done", title: "Intro" }, { id: "todo", title: "Basics" }],
            roadmaps: [{ role_code: "dev", title: "Backend" }], enrolments: 50, completions: 40,
        });
        const profile = normaliseProfile({ ...base, enrolments: [{ course_id: "done", status: "completed" }] });
        // Every level pairing of the self-declared level, then every User Level against every course level.
        for (const level of ["beginner", "intermediate", "advanced", "expert", "master"]) {
            take(scoreCourse(profile, { ...rich, level }).reasons);
        }
        take(scoreCourse({ ...profile, goalCodes: ["a"] }, rich).reasons);
        for (let userLevel = 1; userLevel <= 60; userLevel += 1) {
            const levelled = normaliseProfile({ ...base, exp: 500, exp_level: userLevel, enrolments: [{ course_id: "done", status: "completed", completed_at: new Date().toISOString() }] });
            for (const level of ["beginner", "intermediate", "advanced", "expert", "master"]) {
                take(scoreCourse({ ...levelled, recentTracks: new Set(["Backend"]) }, { ...rich, level }).reasons);
            }
        }
        // Fallbacks: a brand-new learner, then a learner whose preferences match nothing.
        take(rankCourses(normaliseProfile({}), [course("first", { level: "beginner" })]).items.flatMap((i) => i.reasons));
        take(rankCourses(normaliseProfile({ goal_codes: ["x"] }), [course("pop", { students: 9 }), course("new", { students: 0 })]).items.flatMap((i) => i.reasons));
        return [...texts];
    };

    it("translates every sentence the service writes, and every pattern is still reachable", () => {
        const t = createTranslator({ locale: "vi", messages: messagesFor("vi"), namespace: "onboarding" });
        const texts = produced();

        expect(texts.length).toBeGreaterThanOrEqual(REASONS.length);
        for (const text of texts) expect(translateReason(t, text), text).not.toBe(text);
        for (const [pattern] of REASONS) expect(texts.some((text) => pattern.test(text)), String(pattern)).toBe(true);
    });
});

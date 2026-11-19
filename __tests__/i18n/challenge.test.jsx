// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

import { setTestLocale } from "@/__tests__/helpers/intl";
import { TooltipProvider } from "@/components/shadcn/tooltip";

const quizState = {
    attempted: false,
    attemptsUsed: 0,
    maxAttempts: 3,
    questions: [{ id: 1, type: "single_choice", content: "Pick one", points: 2, options: [{ id: 1, content: "A" }, { id: 2, content: "B" }] }],
};
const workspace = {
    language: "javascript",
    starterCode: "function f() {}",
    filePath: "solution.js",
    tests: [{ id: "t1", name: "adds", isHidden: false, input: [1], expected: 2 }],
    hiddenCount: 2,
    maxAttempts: 5,
    attempts: 1,
    snippets: [{ id: "s1", label: "A piece", code: "return 1" }],
};

vi.mock("@tanstack/react-query", () => ({
    useQuery: (options) => (options.key === "workspace"
        ? { data: workspace, isLoading: false, isPending: false, isError: false }
        : options.key === "history"
            ? { data: { submissions: [], points: 0 }, isLoading: false, isError: false }
            : { data: quizState, isLoading: false, isPending: false, isError: false, refetch: vi.fn() }),
    useQueryClient: () => ({ invalidateQueries: vi.fn() }),
}));
vi.mock("next-auth/react", () => ({ useSession: () => ({ status: "authenticated", data: { user: { id: "u1" } } }) }));
vi.mock("@/contexts/appContext", () => ({ useApp: () => ({ showAlert: vi.fn() }) }));
vi.mock("@/components/ui/level", () => ({ announceRewards: vi.fn() }));
vi.mock("@/queries/challenge.query", () => ({
    challengeQueries: { quizState: () => ({ key: "quiz" }), workspace: () => ({ key: "workspace" }) },
}));
vi.mock("@/queries/codeSubmission.query", () => ({
    codeSubmissionKeys: { history: () => ["history"] },
    codeSubmissionQueries: { history: () => ({ key: "history" }), code: () => ({ key: "code" }) },
}));
vi.mock("@/mutations/challenge.mutation", () => {
    const mutation = () => ({ isPending: false, isSuccess: false, isError: false, mutateAsync: vi.fn() });
    return { useSubmitQuiz: mutation, useSubmitCoding: mutation, useRunCodingSamples: mutation };
});
vi.mock("@/hooks/useCodeDraft", () => ({
    default: () => ({ ready: true, code: "function f() {}", setCode: vi.fn(), flush: vi.fn(), status: "idle", lastSavedAt: null, resetToStarter: vi.fn(), markSubmitted: vi.fn() }),
}));

const { default: QuizChallenge } = await import("@/components/learning/[id]/challenges/quizChallenge");
const { default: CodingChallenge } = await import("@/components/learning/[id]/challenges/codingChallenge");

describe("challenge strings in vi", () => {
    beforeEach(() => setTestLocale("vi"));
    afterEach(cleanup);

    it("quiz shows the submit button, the progress counter and the answer count", () => {
        const { container } = render(<QuizChallenge challenge={{ id: "c1" }} />);
        expect(screen.getByRole("button", { name: "Nộp bài" })).toBeTruthy();
        expect(container.textContent).toContain("Câu hỏi 1 / 1");
        expect(container.textContent).toContain("Đã trả lời 0/1 · lần thử 1/3");
        expect(screen.getByText("Chọn một đáp án.")).toBeTruthy();
    });

    it("coding challenge shows run, test cases, attempts left and used pieces", () => {
        const { container } = render(
            <TooltipProvider>
                <CodingChallenge challenge={{ id: "c2", title: "Add", type: "coding" }} />
            </TooltipProvider>
        );
        expect(screen.getByRole("button", { name: /Chạy code/ })).toBeTruthy();
        expect(screen.getByRole("tab", { name: /Ca kiểm thử/ })).toBeTruthy();
        expect(container.textContent).toContain("Còn 4/5 lượt thử");
        expect(container.textContent).toContain("Đã dùng 0/1");
        expect(container.textContent).toContain("Dòng 1, Cột 1");
    });
});

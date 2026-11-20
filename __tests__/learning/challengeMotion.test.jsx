// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

import { TooltipProvider } from "@/components/shadcn/tooltip";

/**
 * When the workspace's feedback motion plays: once per result, in the panel the learner is looking
 * at, and not again on a tab switch. The queries, mutations and draft are replaced; a python
 * workspace takes the server path (runSamples / submit without hidden results), as production does.
 */
const quizState = {
    attempted: false,
    attemptsUsed: 0,
    maxAttempts: 3,
    questions: [1, 2, 3].map((id) => ({ id, type: "single_choice", content: `Question ${id}`, points: 1, options: [{ id: 1, content: "A" }, { id: 2, content: "B" }] })),
};
const workspace = {
    language: "python",
    serverGraded: true,
    starterCode: "def f(): pass",
    filePath: "solution.py",
    tests: [{ id: "t1", name: "adds", isHidden: false, input: [1], expected: 2 }],
    hiddenCount: 2,
    maxAttempts: 5,
    attempts: 1,
    snippets: [],
};
const flags = { workspaceLoading: false };
const runSamples = vi.fn();
const submitCoding = vi.fn();

vi.mock("@tanstack/react-query", () => ({
    useQuery: (options) => (options.key === "workspace"
        ? (flags.workspaceLoading ? { data: undefined, isLoading: true, isPending: true, isError: false } : { data: workspace, isLoading: false, isPending: false, isError: false })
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
    const idle = { isPending: false, isSuccess: false, isError: false };
    return {
        useSubmitQuiz: () => ({ ...idle, mutateAsync: vi.fn() }),
        useSubmitCoding: () => ({ ...idle, mutateAsync: (...args) => submitCoding(...args) }),
        useRunCodingSamples: () => ({ ...idle, mutateAsync: (...args) => runSamples(...args) }),
    };
});
vi.mock("@/hooks/useCodeDraft", () => ({
    default: () => ({ ready: true, code: "def f(): pass", setCode: vi.fn(), flush: vi.fn(), status: "idle", lastSavedAt: null, resetToStarter: vi.fn(), markSubmitted: vi.fn() }),
}));

const { default: QuizChallenge } = await import("@/components/learning/[id]/challenges/quizChallenge");
const { default: CodingChallenge } = await import("@/components/learning/[id]/challenges/codingChallenge");

afterEach(() => { cleanup(); runSamples.mockReset(); submitCoding.mockReset(); flags.workspaceLoading = false; });

const has = (node, name) => (node.getAttribute("class") || "").split(/\s+/).includes(name);
// React binds the prefixed name in jsdom (its style has WebkitAnimation); browsers fire the plain event.
const endAnimation = (node) => fireEvent(node, new Event("webkitAnimationEnd", { bubbles: true }));
// Radix tabs activate on mouse down.
const openTab = (name) => fireEvent.mouseDown(screen.getByRole("tab", { name }), { button: 0 });

describe("coding challenge feedback", () => {
    const coding = () => render(<TooltipProvider><CodingChallenge challenge={{ id: "c2", title: "Add", type: "coding" }} /></TooltipProvider>);
    const sample = (status) => ({ tests: [{ id: "t1", status, output: status === "passed" ? 2 : 1 }] });
    const run = async (status) => {
        runSamples.mockResolvedValue(sample(status));
        fireEvent.click(screen.getByRole("button", { name: "Run" }));
        return screen.findByText(status === "passed" ? /sample tests passed/ : /sample tests failed/);
    };
    const submit = async (passed) => {
        submitCoding.mockResolvedValue({ passed, testsPassed: passed ? 3 : 1, testsTotal: 3, tests: [], score: passed ? 100 : 33, points: 10, awardedPoints: 0, awardedExp: 0, submissionId: "s1", submittedAt: "2026-11-20T00:00:00Z" });
        fireEvent.click(screen.getByRole("button", { name: "Submit" }));
        await screen.findByText(passed ? "Challenge solved" : "Not all tests passed yet");
    };
    const testList = (container) => container.querySelector('[role="tabpanel"][data-state="active"] ul');

    it("a failed run shakes the Output summary once", async () => {
        coding();
        const line = await run("failed");
        expect(has(line, "animate-shake")).toBe(true);
        endAnimation(line);
        expect(has(screen.getByText(/sample tests failed/), "animate-shake")).toBe(false);
    });

    it("a passed run pops the summary icon, and a tab switch does not replay it", async () => {
        coding();
        const line = await run("passed");
        expect(has(line, "animate-shake")).toBe(false);
        expect(has(line.querySelector("svg"), "animate-pop")).toBe(true);

        openTab(/Tests/);
        openTab(/Output/);
        expect(has(screen.getByText(/sample tests passed/).querySelector("svg"), "animate-pop")).toBe(false);
    });

    it("a failed submit shakes the test list in the Tests panel, with no hidden results to show", async () => {
        const { container } = coding();
        await run("passed");
        await submit(false);
        expect(has(testList(container), "animate-shake")).toBe(true);
        endAnimation(testList(container));
        expect(has(testList(container), "animate-shake")).toBe(false);
    });

    it("a passed submit pops the passed test icons in the Tests panel, then stops", async () => {
        const { container } = coding();
        await run("passed");
        await submit(true);
        const icon = () => testList(container).querySelector("li svg");
        expect(has(icon(), "animate-pop")).toBe(true);
        endAnimation(icon());
        expect(has(icon(), "animate-pop")).toBe(false);
    });

    it("the loading placeholder's band stays on editor tokens", () => {
        flags.workspaceLoading = true;
        const { container } = coding();
        const block = container.querySelector('[data-slot="skeleton"]');
        expect(has(block, "after:via-background/60")).toBe(false);
        expect(has(block, "after:via-editor-foreground/10")).toBe(true);
        expect(has(block, "dark:after:via-editor-foreground/10")).toBe(true);
    });
});

describe("quiz question slide", () => {
    const question = (container) => container.querySelector('[role="radiogroup"]').parentElement;
    const dot = (container, n) => container.querySelectorAll("nav button")[n - 1];

    it("does not slide on load, then arrives from the side the learner moved to", () => {
        const { container } = render(<QuizChallenge challenge={{ id: "c1" }} />);
        expect(has(question(container), "animate-slide-in")).toBe(false);

        fireEvent.click(dot(container, 3));
        expect(container.textContent).toContain("Question 3");
        expect(has(question(container), "animate-slide-in")).toBe(true);
        expect(question(container).style.getPropertyValue("--slide-from")).toBe("16px");

        fireEvent.click(dot(container, 2));
        expect(container.textContent).toContain("Question 2");
        expect(question(container).style.getPropertyValue("--slide-from")).toBe("-16px");
    });

    it("re-mounts only the question block, so the step dots keep their elements", () => {
        const { container } = render(<QuizChallenge challenge={{ id: "c1" }} />);
        const before = { block: question(container), dot: dot(container, 2) };
        fireEvent.click(dot(container, 2));
        expect(question(container)).not.toBe(before.block);
        expect(dot(container, 2)).toBe(before.dot);
    });
});

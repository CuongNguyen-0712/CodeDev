// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render as rtlRender, screen } from "@testing-library/react";

/** A loaded post is not dirty: the status stays quiet, nothing is saved and no beforeunload guard is armed. */
const post = { id: "pst_1", title: "Hello", tags: ["frontend"], body: "line one\r\nline two\r\n", coverUrl: undefined, status: "draft" };
const actions = vi.hoisted(() => ({
    createDraftAction: vi.fn(),
    saveDraftAction: vi.fn(async () => ({ success: true, data: { version: 2, savedAt: "2026-11-20T09:00:00.000Z" } })),
    commitPostAction: vi.fn(),
}));

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));
vi.mock("next/dynamic", () => ({ default: () => () => null }));
vi.mock("@/contexts/appContext", () => ({ useApp: () => ({ showAlert: vi.fn() }) }));
vi.mock("@/components/ui/level", () => ({ announceRewards: vi.fn() }));
vi.mock("@/actions/blog.actions", () => actions);
vi.mock("@/lib/blog/draftStore", () => ({ readLocalDraft: async () => null, writeLocalDraft: async () => {}, deleteLocalDraft: async () => {}, moveLocalDraft: async () => {} }));
vi.mock("@/mutations/blog.mutation", () => ({ useCancelSchedule: () => ({ isPending: false, mutate: vi.fn() }), useCommitPost: () => ({}), useUploadBlogImage: () => ({ mutateAsync: vi.fn() }) }));
vi.mock("@/queries/blog.query", () => ({ blogQueries: { mine: () => ({ queryKey: ["mine"] }), post: () => ({ queryKey: ["post"] }) } }));
vi.mock("@tanstack/react-query", () => ({ useQuery: ({ queryKey }) => ({ isPending: false, isError: false, data: queryKey[0] === "mine" ? { trusted: true } : post }) }));

Element.prototype.hasPointerCapture ??= () => false;
Element.prototype.releasePointerCapture ??= () => {};
Element.prototype.scrollIntoView ??= () => {};

const { default: PostEditor } = await import("@/components/blog/postEditor");
const { TooltipProvider } = await import("@/components/shadcn/tooltip");

afterEach(() => { cleanup(); vi.useRealTimers(); actions.saveDraftAction.mockClear(); });

describe("loaded post", () => {
    it("is not dirty, saves nothing (CRLF is normalised) and arms no beforeunload guard", async () => {
        vi.useFakeTimers();
        const add = vi.spyOn(window, "addEventListener");
        rtlRender(<TooltipProvider><PostEditor id="pst_1" /></TooltipProvider>);
        await act(() => vi.advanceTimersByTimeAsync(15000));
        expect(screen.queryByText("Unsaved changes")).toBeNull();
        expect(actions.saveDraftAction).not.toHaveBeenCalled();
        expect(add.mock.calls.some(([type]) => type === "beforeunload")).toBe(false);
        add.mockRestore();
    });

    it("an edit is unsaved and guarded until the autosave lands", async () => {
        vi.useFakeTimers();
        rtlRender(<TooltipProvider><PostEditor id="pst_1" /></TooltipProvider>);
        const add = vi.spyOn(window, "addEventListener");
        fireEvent.change(screen.getByLabelText("Post body in Markdown"), { target: { value: "x" } });
        expect(screen.getByText("Unsaved changes")).toBeTruthy();
        expect(add.mock.calls.some(([type]) => type === "beforeunload")).toBe(true);
        await act(() => vi.advanceTimersByTimeAsync(1600));
        expect(actions.saveDraftAction).toHaveBeenCalledTimes(1);
        expect(screen.queryByText("Unsaved changes")).toBeNull();
        add.mockRestore();
    });
});

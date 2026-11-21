// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render as rtlRender, screen } from "@testing-library/react";

/** The editor saves drafts on its own, offers the local copy back, resolves conflicts and undoes Markdown buttons. */
const router = { push: vi.fn(), replace: vi.fn() };
const savedAt = "2026-11-20T08:00:00.000Z";
const post = {
    id: "pst_1", title: "Hello", tags: ["frontend"], body: "line", status: "draft",
    draft: { title: "Hello", body: "line", tags: ["frontend"], coverUrl: null, version: 3, committedVersion: 0, savedAt },
};
const ok = (data) => ({ success: true, data });
const actions = vi.hoisted(() => ({
    createDraftAction: vi.fn(),
    saveDraftAction: vi.fn(),
    commitPostAction: vi.fn(),
}));
const local = vi.hoisted(() => new Map());

vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("next/dynamic", () => ({ default: () => () => null }));
vi.mock("@/contexts/appContext", () => ({ useApp: () => ({ showAlert: vi.fn() }) }));
vi.mock("@/components/ui/level", () => ({ announceRewards: vi.fn() }));
vi.mock("@/actions/blog.actions", () => actions);
vi.mock("@/lib/actionResult", () => ({
    callAction: async (run) => {
        const result = await run();
        if (result.success) return result.data;
        throw Object.assign(new Error(result.message || "failed"), { status: result.status, code: result.code, details: result.details });
    },
}));
vi.mock("@/lib/blog/draftStore", () => ({
    readLocalDraft: async (key) => local.get(key) ?? null,
    writeLocalDraft: async (key, value) => { local.set(key, value); },
    deleteLocalDraft: async (key) => { local.delete(key); },
    moveLocalDraft: async (from, to) => { if (local.has(from)) local.set(to, local.get(from)); local.delete(from); },
}));
vi.mock("@/mutations/blog.mutation", () => ({ useCommitPost: () => ({ isPending: false, mutate: vi.fn() }), useUploadBlogImage: () => ({ mutateAsync: vi.fn() }) }));
vi.mock("@/queries/blog.query", () => ({ blogQueries: { mine: () => ({ queryKey: ["mine"] }), post: () => ({ queryKey: ["post"] }) } }));
vi.mock("@tanstack/react-query", () => ({ useQuery: ({ queryKey }) => ({ isPending: false, isError: false, data: queryKey[0] === "mine" ? { trusted: true } : post }) }));

Element.prototype.hasPointerCapture ??= () => false;
Element.prototype.releasePointerCapture ??= () => {};
Element.prototype.scrollIntoView ??= () => {};

const { default: PostEditor } = await import("@/components/blog/postEditor");
const { TooltipProvider } = await import("@/components/shadcn/tooltip");
const render = async (ui) => {
    const view = rtlRender(<TooltipProvider>{ui}</TooltipProvider>);
    await act(() => vi.advanceTimersByTimeAsync(0)); // the local-copy read
    return view;
};
const bodyField = () => screen.getByLabelText("Post body in Markdown");

beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-20T09:00:00.000Z"));
    actions.saveDraftAction.mockResolvedValue(ok({ version: 4, savedAt: "2026-11-20T09:00:02.000Z" }));
    actions.createDraftAction.mockResolvedValue(ok({ id: "pst_new", version: 1 }));
});
afterEach(() => {
    cleanup();
    vi.useRealTimers();
    local.clear();
    Object.values(actions).forEach((fn) => fn.mockReset());
    router.replace.mockClear();
});

describe("autosave", () => {
    it("saves once, 1.5 s after typing stops, with the loaded version", async () => {
        await render(<PostEditor id="pst_1" />);
        fireEvent.change(bodyField(), { target: { value: "line two" } });
        await act(() => vi.advanceTimersByTimeAsync(1000));
        expect(actions.saveDraftAction).not.toHaveBeenCalled();
        await act(() => vi.advanceTimersByTimeAsync(600));
        expect(actions.saveDraftAction).toHaveBeenCalledTimes(1);
        expect(actions.saveDraftAction).toHaveBeenCalledWith(expect.objectContaining({
            id: "pst_1", expectedVersion: 3, title: "Hello", body: "line two", tags: ["frontend"], coverUrl: null,
        }));
        await act(() => vi.advanceTimersByTimeAsync(0));
        expect(screen.getByText(/^Saved /)).toBeTruthy();
    });

    it("a 409 opens the conflict dialog, and the server copy replaces the text", async () => {
        actions.saveDraftAction.mockResolvedValue({
            success: false, status: 409, code: "DRAFT_CONFLICT",
            details: { draft: { title: "Hello", body: "server body", tags: ["frontend"], coverUrl: null, version: 7, savedAt } },
        });
        await render(<PostEditor id="pst_1" />);
        fireEvent.change(bodyField(), { target: { value: "mine" } });
        await act(() => vi.advanceTimersByTimeAsync(1600));
        expect(screen.getByRole("alertdialog")).toBeTruthy();
        fireEvent.click(screen.getByRole("button", { name: "Use the server copy" }));
        await act(() => vi.advanceTimersByTimeAsync(0));
        expect(screen.queryByRole("alertdialog")).toBeNull();
        expect(bodyField().value).toBe("server body");
    });
});

describe("local recovery", () => {
    it("offers a newer local copy, and Restore puts it back", async () => {
        local.set("pst_1", { title: "Hello", body: "local body", tags: ["frontend"], coverUrl: null, baseVersion: 3, updatedAt: "2026-11-20T08:30:00.000Z" });
        await render(<PostEditor id="pst_1" />);
        expect(bodyField().value).toBe("line");
        fireEvent.click(screen.getByRole("button", { name: "Restore" }));
        expect(bodyField().value).toBe("local body");
        expect(screen.queryByRole("button", { name: "Restore" })).toBeNull();
    });
});

describe("undo", () => {
    it("Ctrl+Z after Bold restores the text", async () => {
        await render(<PostEditor id="pst_1" />);
        const body = bodyField();
        body.setSelectionRange(0, 4);
        fireEvent.click(screen.getByRole("button", { name: "Bold" }));
        expect(body.value).toBe("**line**");
        fireEvent.keyDown(body, { key: "z", ctrlKey: true });
        expect(body.value).toBe("line");
        fireEvent.keyDown(body, { key: "z", ctrlKey: true, shiftKey: true });
        expect(body.value).toBe("**line**");
        fireEvent.click(screen.getByRole("button", { name: "Undo (Ctrl+Z)" }));
        expect(body.value).toBe("line");
    });
});

describe("/blog/new", () => {
    it("creates the draft on the first keystroke and moves to its edit page", async () => {
        await render(<PostEditor />);
        expect(actions.createDraftAction).not.toHaveBeenCalled();
        fireEvent.change(bodyField(), { target: { value: "H" } });
        await act(() => vi.advanceTimersByTimeAsync(0));
        expect(actions.createDraftAction).toHaveBeenCalledTimes(1);
        expect(router.replace).toHaveBeenCalledWith("/blog/edit/pst_new");
    });
});

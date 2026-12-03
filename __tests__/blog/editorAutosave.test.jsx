// @vitest-environment jsdom
import { Activity } from "react";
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
    listRevisionsAction: vi.fn(),
    getRevisionAction: vi.fn(),
    restoreRevisionAction: vi.fn(),
}));
const local = vi.hoisted(() => new Map());
const showAlert = vi.hoisted(() => vi.fn());
const upload = vi.hoisted(() => ({ mutateAsync: vi.fn() }));

vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("next/dynamic", () => ({ default: () => () => null }));
vi.mock("@/contexts/appContext", () => ({ useApp: () => ({ showAlert }) }));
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
vi.mock("@/mutations/blog.mutation", () => ({ useCancelSchedule: () => ({ isPending: false, mutate: vi.fn() }), useCommitPost: () => ({ isPending: false, mutate: vi.fn() }), useUploadBlogImage: () => upload }));
vi.mock("@/queries/blog.query", () => ({ blogQueries: { mine: () => ({ queryKey: ["mine"] }), post: () => ({ queryKey: ["post"] }) } }));
vi.mock("@tanstack/react-query", () => ({ useQuery: ({ queryKey }) => ({ isPending: false, isError: false, data: queryKey[0] === "mine" ? { trusted: true } : post }) }));

Element.prototype.hasPointerCapture ??= () => false;
Element.prototype.releasePointerCapture ??= () => {};
Element.prototype.scrollIntoView ??= () => {};
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };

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
    showAlert.mockClear();
    upload.mutateAsync.mockReset();
});
const pending = () => {
    let resolve;
    const promise = new Promise((done) => { resolve = done; });
    return { promise, resolve };
};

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
        fireEvent.click(screen.getByRole("button", { name: "Use saved version" }));
        await act(() => vi.advanceTimersByTimeAsync(0));
        expect(screen.queryByRole("alertdialog")).toBeNull();
        expect(bodyField().value).toBe("server body");
        // The author's copy stays on the device under its own key; the plain key no longer holds it.
        expect(local.get("pst_1:conflict")).toMatchObject({ body: "mine", baseVersion: 3 });
        await act(() => vi.advanceTimersByTimeAsync(600));
        expect(local.has("pst_1")).toBe(false);
    });

    it("a save that lands while the text moved on rewrites the local copy on the new version", async () => {
        const save = pending();
        actions.saveDraftAction.mockReturnValueOnce(save.promise);
        await render(<PostEditor id="pst_1" />);
        fireEvent.change(bodyField(), { target: { value: "one" } });
        await act(() => vi.advanceTimersByTimeAsync(1600)); // the save is in flight
        fireEvent.change(bodyField(), { target: { value: "one two" } });
        await act(() => vi.advanceTimersByTimeAsync(600));
        expect(local.get("pst_1")).toMatchObject({ body: "one two", baseVersion: 3 });
        await act(async () => { save.resolve(ok({ version: 4, savedAt: "2026-11-20T09:00:02.000Z" })); });
        await act(() => vi.advanceTimersByTimeAsync(600));
        // A reload now would still offer "one two" (base 4 = server 4), not call it stale.
        expect(local.get("pst_1")).toMatchObject({ body: "one two", baseVersion: 4 });
    });

    it("a 400 shows the reason and guards the page, and the next edit saves again", async () => {
        actions.saveDraftAction.mockResolvedValueOnce({ success: false, status: 400, message: "body: Too big" });
        const add = vi.spyOn(window, "addEventListener");
        await render(<PostEditor id="pst_1" />);
        fireEvent.change(bodyField(), { target: { value: "too long" } });
        await act(() => vi.advanceTimersByTimeAsync(1600));
        expect(screen.getAllByText("Not saved: Too big").length).toBeGreaterThan(0);
        expect(add.mock.calls.filter(([type]) => type === "beforeunload").length).toBeGreaterThan(0);
        await act(() => vi.advanceTimersByTimeAsync(60000));
        expect(actions.saveDraftAction).toHaveBeenCalledTimes(1);
        fireEvent.change(bodyField(), { target: { value: "trimmed" } });
        await act(() => vi.advanceTimersByTimeAsync(1600));
        expect(actions.saveDraftAction).toHaveBeenCalledTimes(2);
        expect(screen.getByText(/^Saved /)).toBeTruthy();
        add.mockRestore();
    });

    it("leaving while a save is in flight still sends the newer text", async () => {
        const save = pending();
        actions.saveDraftAction.mockReturnValueOnce(save.promise);
        const view = await render(<PostEditor id="pst_1" />);
        fireEvent.change(bodyField(), { target: { value: "one" } });
        await act(() => vi.advanceTimersByTimeAsync(1600));
        fireEvent.change(bodyField(), { target: { value: "one two" } });
        view.unmount();
        await act(() => vi.advanceTimersByTimeAsync(0));
        await act(async () => { save.resolve(ok({ version: 4, savedAt: "2026-11-20T09:00:02.000Z" })); });
        await act(() => vi.advanceTimersByTimeAsync(0));
        expect(actions.saveDraftAction).toHaveBeenCalledTimes(2);
        expect(actions.saveDraftAction).toHaveBeenLastCalledWith(expect.objectContaining({ body: "one two", expectedVersion: 4 }));
    });

    it("leaving with unsaved text sends one last save", async () => {
        const view = await render(<PostEditor id="pst_1" />);
        fireEvent.change(bodyField(), { target: { value: "last words" } });
        view.unmount();
        await act(() => vi.advanceTimersByTimeAsync(0));
        expect(actions.saveDraftAction).toHaveBeenCalledTimes(1);
        expect(actions.saveDraftAction).toHaveBeenCalledWith(expect.objectContaining({ body: "last words" }));
    });

    it("a blocked draft makes Publish say why instead of doing nothing", async () => {
        actions.saveDraftAction.mockResolvedValue({ success: false, status: 403, message: "This post cannot be edited right now" });
        await render(<PostEditor id="pst_1" />);
        fireEvent.change(bodyField(), { target: { value: "x" } });
        await act(() => vi.advanceTimersByTimeAsync(1600));
        showAlert.mockClear();
        fireEvent.click(screen.getByRole("button", { name: "Publish" }));
        await act(() => vi.advanceTimersByTimeAsync(0));
        expect(showAlert).toHaveBeenCalledWith(403, "This post cannot be edited right now", undefined, { id: "blog-draft-blocked" });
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

describe("conflict copy", () => {
    it("is offered on the next open with its own wording", async () => {
        local.set("pst_1:conflict", { title: "Hello", body: "mine", tags: ["frontend"], coverUrl: null, baseVersion: 2, updatedAt: "2026-11-20T08:30:00.000Z" });
        await render(<PostEditor id="pst_1" />);
        expect(screen.getByText(/^Your text from before you used the saved version/)).toBeTruthy();
        expect(screen.getByRole("button", { name: "View" })).toBeTruthy();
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

    it("a paste is its own step, not merged into the typing before it", async () => {
        await render(<PostEditor id="pst_1" />);
        const body = bodyField();
        fireEvent.change(body, { target: { value: "linex" } });
        fireEvent.input(body, { target: { value: "linexPASTED" }, inputType: "insertFromPaste" });
        expect(body.value).toBe("linexPASTED");
        fireEvent.keyDown(body, { key: "z", ctrlKey: true });
        expect(body.value).toBe("linex");
    });

    it("an upload that ends after its placeholder was undone goes in at the caret, and undo never brings the placeholder back", async () => {
        const sent = pending();
        upload.mutateAsync.mockReturnValueOnce(sent.promise);
        await render(<PostEditor id="pst_1" />);
        const body = bodyField();
        body.setSelectionRange(4, 4);
        fireEvent.paste(body, { clipboardData: { files: [new File(["x"], "a.png", { type: "image/png" })] } });
        expect(body.value).toBe("line![Uploading… 1]()");
        fireEvent.keyDown(body, { key: "z", ctrlKey: true });
        expect(body.value).toBe("line");
        body.setSelectionRange(0, 0);
        await act(async () => { sent.resolve({ url: "https://res.cloudinary.com/x/a.png" }); });
        expect(body.value).toBe("![image](https://res.cloudinary.com/x/a.png)line");
        expect(showAlert).toHaveBeenCalledWith(200, "The image's placeholder was removed, so the image went in at the cursor.");
        fireEvent.keyDown(body, { key: "z", ctrlKey: true });
        fireEvent.keyDown(body, { key: "z", ctrlKey: true, shiftKey: true });
        fireEvent.keyDown(body, { key: "z", ctrlKey: true, shiftKey: true });
        expect(body.value).not.toContain("Uploading");
    });
});

describe("/blog/new", () => {
    afterEach(() => window.history.replaceState(null, "", "/"));

    it("creates the draft on the first keystroke and rewrites the address without leaving the page", async () => {
        window.history.replaceState(null, "", "/vi/blog/new");
        await render(<PostEditor />);
        expect(actions.createDraftAction).not.toHaveBeenCalled();
        const body = bodyField();
        body.focus();
        fireEvent.change(body, { target: { value: "H" } });
        await act(() => vi.advanceTimersByTimeAsync(0));
        expect(actions.createDraftAction).toHaveBeenCalledTimes(1);
        expect(window.location.pathname).toBe("/vi/blog/edit/pst_new");
        // No navigation: the same field stays mounted and focused, so the caret is not lost mid-word.
        expect(router.replace).not.toHaveBeenCalled();
        expect(bodyField()).toBe(body);
        expect(document.activeElement).toBe(body);
    });

    it("opens empty when the router shows the page again (Activity), not with the last post", async () => {
        const page = (mode) => <TooltipProvider><Activity mode={mode}><PostEditor /></Activity></TooltipProvider>;
        const view = rtlRender(page("visible"));
        await act(() => vi.advanceTimersByTimeAsync(0));
        fireEvent.change(bodyField(), { target: { value: "first post" } });
        await act(() => vi.advanceTimersByTimeAsync(0));
        expect(actions.createDraftAction).toHaveBeenCalledTimes(1);

        view.rerender(page("hidden"));
        await act(() => vi.advanceTimersByTimeAsync(2000));
        view.rerender(page("visible"));
        await act(() => vi.advanceTimersByTimeAsync(0));
        expect(bodyField().value).toBe("");
        // The next keystroke starts a new draft instead of writing into the first one.
        fireEvent.change(bodyField(), { target: { value: "second" } });
        await act(() => vi.advanceTimersByTimeAsync(0));
        expect(actions.createDraftAction).toHaveBeenCalledTimes(2);
    });
});

describe("a page the router kept hidden", () => {
    it("still autosaves when shown again, from the version it last saved", async () => {
        const page = (mode) => <TooltipProvider><Activity mode={mode}><PostEditor id="pst_1" /></Activity></TooltipProvider>;
        const view = rtlRender(page("visible"));
        await act(() => vi.advanceTimersByTimeAsync(0));
        fireEvent.change(bodyField(), { target: { value: "line two" } });
        await act(() => vi.advanceTimersByTimeAsync(1600));
        expect(actions.saveDraftAction).toHaveBeenCalledTimes(1);
        await act(() => vi.advanceTimersByTimeAsync(0));

        view.rerender(page("hidden"));
        await act(() => vi.advanceTimersByTimeAsync(100));
        view.rerender(page("visible"));
        await act(() => vi.advanceTimersByTimeAsync(0));
        fireEvent.change(bodyField(), { target: { value: "line three" } });
        await act(() => vi.advanceTimersByTimeAsync(1600));
        expect(actions.saveDraftAction).toHaveBeenCalledTimes(2);
        expect(actions.saveDraftAction).toHaveBeenLastCalledWith(expect.objectContaining({ id: "pst_1", expectedVersion: 4, body: "line three" }));
    });
});

describe("revision history in the editor", () => {
    const revision = { id: 2, reason: "manual", draftVersion: 4, createdAt: "2026-11-20T08:00:00.000Z", title: "Hello", words: 2, live: false };
    const openAndPick = async () => {
        actions.listRevisionsAction.mockResolvedValue(ok([revision]));
        actions.getRevisionAction.mockResolvedValue(ok({ id: 2, reason: "manual", title: "Hello", body: "old body", tags: ["frontend"], coverUrl: null, createdAt: revision.createdAt }));
        await render(<PostEditor id="pst_1" />);
        fireEvent.click(screen.getAllByRole("button", { name: "History" })[0]);
        await act(() => vi.advanceTimersByTimeAsync(0));
        fireEvent.click(screen.getByRole("button", { name: /Saved by hand/ }));
        await act(() => vi.advanceTimersByTimeAsync(0));
        fireEvent.click(screen.getByRole("button", { name: "Restore this version" }));
        await act(() => vi.advanceTimersByTimeAsync(0));
    };

    it("restore loads the version, takes its version number and leaves an earlier conflict copy alone", async () => {
        actions.restoreRevisionAction.mockResolvedValue(ok({ version: 8, savedAt, title: "Hello", body: "old body", tags: ["frontend"], coverUrl: null }));
        const conflictCopy = { title: "Hello", body: "only here", tags: ["frontend"], coverUrl: null, baseVersion: 2, updatedAt: "2026-11-20T08:30:00.000Z" };
        local.set("pst_1:conflict", conflictCopy);
        await openAndPick();
        fireEvent.click(screen.getByRole("button", { name: "Restore" }));
        await act(() => vi.advanceTimersByTimeAsync(0));
        expect(actions.restoreRevisionAction).toHaveBeenCalledWith({ id: "pst_1", revisionId: 2, expectedVersion: 3 });
        expect(bodyField().value).toBe("old body");
        // The server's restore revision keeps the replaced text; the device copy is the author's earlier conflict copy.
        expect(local.get("pst_1:conflict")).toEqual(conflictCopy);
        // The next edit saves on the restored version, and the restore itself sent no save.
        fireEvent.change(bodyField(), { target: { value: "old body!" } });
        await act(() => vi.advanceTimersByTimeAsync(1600));
        expect(actions.saveDraftAction).toHaveBeenCalledWith(expect.objectContaining({ expectedVersion: 8, body: "old body!" }));
    });

    it("a stale restore (409 with the server draft) opens the conflict dialog", async () => {
        actions.restoreRevisionAction.mockResolvedValue({
            success: false, status: 409, code: "DRAFT_CONFLICT",
            details: { draft: { title: "Hello", body: "server body", tags: ["frontend"], coverUrl: null, version: 9, savedAt } },
        });
        await openAndPick();
        fireEvent.click(screen.getByRole("button", { name: "Restore" }));
        await act(() => vi.advanceTimersByTimeAsync(0));
        await act(() => vi.advanceTimersByTimeAsync(500)); // the sheet leaves, then the dialog opens
        expect(screen.getByText(/Saved somewhere else/)).toBeTruthy();
        fireEvent.click(screen.getByRole("button", { name: "Use saved version" }));
        await act(() => vi.advanceTimersByTimeAsync(0));
        expect(bodyField().value).toBe("server body");
    });

    it("blocks a restore while the latest edit cannot be saved", async () => {
        await openAndPick();
        actions.saveDraftAction.mockResolvedValue({ success: false, status: 400, message: "bad" });
        fireEvent.change(bodyField(), { target: { value: "unsaved text" } });
        fireEvent.click(screen.getByRole("button", { name: "Restore" }));
        await act(() => vi.advanceTimersByTimeAsync(0));
        expect(actions.restoreRevisionAction).not.toHaveBeenCalled();
        expect(showAlert).toHaveBeenCalledWith(409, expect.stringContaining("not saved yet"));
        expect(bodyField().value).toBe("unsaved text");
    });

    it("sends the version the pending edit was just saved at, not the one from before", async () => {
        actions.restoreRevisionAction.mockResolvedValue(ok({ version: 5, savedAt, title: "Hello", body: "old body", tags: ["frontend"], coverUrl: null }));
        await openAndPick();
        fireEvent.change(bodyField(), { target: { value: "typed meanwhile" } });
        fireEvent.click(screen.getByRole("button", { name: "Restore" }));
        await act(() => vi.advanceTimersByTimeAsync(0));
        expect(actions.saveDraftAction).toHaveBeenCalledWith(expect.objectContaining({ expectedVersion: 3, body: "typed meanwhile" }));
        expect(actions.restoreRevisionAction).toHaveBeenCalledWith({ id: "pst_1", revisionId: 2, expectedVersion: 4 });
        expect(bodyField().value).toBe("old body");
    });
});

// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render as rtlRender, screen, waitFor } from "@testing-library/react";

/** The full-screen editor: leave guard on the close button, unsaved state until a save, block-type select. */
const router = { push: vi.fn(), replace: vi.fn() };
const draft = { id: "pst_1", title: "Hello", tags: ["frontend"], body: "line", status: "draft" };
const mutation = { isPending: false, mutate: vi.fn((_, options) => options.onSuccess({ id: "pst_1", status: "draft" })) };
const actions = vi.hoisted(() => ({
    createDraftAction: vi.fn(async () => ({ success: true, data: { id: "pst_1", version: 1 } })),
    saveDraftAction: vi.fn(async () => ({ success: true, data: { version: 2, savedAt: "2026-11-20T09:00:00.000Z" } })),
    commitPostAction: vi.fn(),
}));

vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("next/dynamic", () => ({ default: () => () => null }));
vi.mock("@/contexts/appContext", () => ({ useApp: () => ({ showAlert: vi.fn() }) }));
vi.mock("@/components/ui/level", () => ({ announceRewards: vi.fn() }));
vi.mock("@/actions/blog.actions", () => actions);
vi.mock("@/lib/blog/draftStore", () => ({ readLocalDraft: async () => null, writeLocalDraft: async () => {}, deleteLocalDraft: async () => {}, moveLocalDraft: async () => {} }));
vi.mock("@/mutations/blog.mutation", () => ({ useCancelSchedule: () => ({ isPending: false, mutate: vi.fn() }), useCommitPost: () => mutation, useUploadBlogImage: () => ({ mutateAsync: vi.fn() }) }));
vi.mock("@/queries/blog.query", () => ({ blogQueries: { mine: () => ({ queryKey: ["mine"] }), post: () => ({ queryKey: ["post"] }) } }));
vi.mock("@tanstack/react-query", () => ({ useQuery: ({ queryKey }) => ({ isPending: false, isError: false, data: queryKey[0] === "mine" ? { trusted: true } : draft }) }));

// Radix Select needs these in jsdom.
Element.prototype.hasPointerCapture ??= () => false;
Element.prototype.releasePointerCapture ??= () => {};
Element.prototype.scrollIntoView ??= () => {};

const { default: PostEditor } = await import("@/components/blog/postEditor");
const { TooltipProvider } = await import("@/components/shadcn/tooltip");
// The app mounts one TooltipProvider for the whole tree (contexts/providers.jsx).
const render = (ui) => rtlRender(<TooltipProvider>{ui}</TooltipProvider>);

afterEach(() => { cleanup(); router.push.mockClear(); mutation.mutate.mockClear(); actions.saveDraftAction.mockClear(); });

const edit = () => fireEvent.change(screen.getByLabelText("Post body in Markdown"), { target: { value: "line changed" } });

describe("close button", () => {
    it("navigates to my posts when nothing changed", () => {
        render(<PostEditor id="pst_1" />);
        const close = screen.getByRole("link", { name: "Close" });
        expect(close.getAttribute("href")).toBe("/blog/me");
        expect(screen.queryByRole("alertdialog")).toBeNull();
    });

    it("asks first when there are unsaved changes", () => {
        render(<PostEditor id="pst_1" />);
        edit();
        fireEvent.click(screen.getByRole("button", { name: "Close" }));
        expect(screen.getByRole("alertdialog")).toBeTruthy();
        expect(router.push).not.toHaveBeenCalled();
        fireEvent.click(screen.getByRole("button", { name: "Leave" }));
        expect(router.push).toHaveBeenCalledWith("/blog/me");
    });

    it("stops asking once the draft is saved", async () => {
        render(<PostEditor id="pst_1" />);
        edit();
        fireEvent.click(screen.getByRole("button", { name: "Save draft" }));
        // Save draft is a manual draft save (a checkpoint), not a commit.
        await waitFor(() => expect(screen.getByRole("link", { name: "Close" })).toBeTruthy());
        // Only the manual save counts: the previous test's editor sends its last save on unmount.
        const manual = actions.saveDraftAction.mock.calls.filter(([input]) => input.checkpoint);
        expect(manual).toHaveLength(1);
        expect(manual[0][0]).toMatchObject({ id: "pst_1", body: "line changed" });
        expect(mutation.mutate).not.toHaveBeenCalled();
        expect(screen.queryByRole("alertdialog")).toBeNull();
    });
});

describe("block type", () => {
    it("Heading 2 turns the current line into ## ...", () => {
        render(<PostEditor id="pst_1" />);
        const body = screen.getByLabelText("Post body in Markdown");
        body.setSelectionRange(2, 2);
        fireEvent.pointerDown(screen.getByRole("combobox", { name: "Block type" }), { button: 0, ctrlKey: false, pointerType: "mouse" });
        fireEvent.click(screen.getByRole("option", { name: "Heading 2" }));
        expect(body.value).toBe("## line");
    });
});

describe("landmarks", () => {
    it("has one main and a level-1 heading", () => {
        render(<PostEditor id="pst_1" />);
        expect(screen.getByRole("main")).toBeTruthy();
        expect(screen.getByRole("heading", { level: 1, name: "Edit post" })).toBeTruthy();
    });
});

describe("top bar and toolbar", () => {
    it("keeps the save status in the accessibility tree at every width; only Saved hides below md", async () => {
        render(<PostEditor id="pst_1" />);
        edit();
        // Below md a state other than Saved is one visible mark; its words stay for screen readers and in the title.
        const unsaved = screen.getByText("Unsaved changes");
        const status = unsaved.parentElement;
        expect(status.className).not.toMatch(/(^| )(sr-only|hidden)( |$)/);
        expect(unsaved.className).toContain("max-md:sr-only");
        expect(status.getAttribute("title")).toBe("Unsaved changes");
        expect(status.querySelector("svg[aria-hidden=true]")).toBeTruthy();
        fireEvent.click(screen.getByRole("button", { name: "Save draft" }));
        const saved = (await screen.findByText(/^Saved /)).parentElement;
        expect(saved.className).toMatch(/(^| )sr-only( |$)/);
        expect(saved.className).toContain("md:not-sr-only");
        expect(saved.className).not.toMatch(/(^| )hidden( |$)/);
    });

    it("icon buttons are named by aria-label and carry a Tooltip, not a title", () => {
        render(<PostEditor id="pst_1" />);
        for (const name of ["Close", "Bold", "Add image", "Undo (Ctrl+Z)", "Redo (Ctrl+Shift+Z)"]) {
            const control = screen.getAllByRole(name === "Close" ? "link" : "button", { name })[0];
            expect(control.hasAttribute("title")).toBe(false);
            expect(control.getAttribute("data-state")).toBe("closed"); // set by TooltipTrigger
        }
        expect(document.querySelector("[title]")).toBeNull();
    });
});

describe("unpublished changes badge", () => {
    const ahead = { title: "Hello", body: "line", tags: ["frontend"], coverUrl: null, version: 3, committedVersion: 2, savedAt: "2026-11-20T09:00:00.000Z" };
    afterEach(() => { delete draft.draft; delete draft.publishedAt; });

    it("shows when a published post's draft is ahead of the committed copy", () => {
        Object.assign(draft, { draft: ahead, publishedAt: "2026-11-19T09:00:00.000Z" });
        render(<PostEditor id="pst_1" />);
        expect(screen.getByText("Unpublished changes")).toBeTruthy();
    });

    it("stays hidden on a post never published, even with a committed version behind the draft", () => {
        Object.assign(draft, { draft: ahead });
        render(<PostEditor id="pst_1" />);
        expect(screen.queryByText("Unpublished changes")).toBeNull();
    });
});

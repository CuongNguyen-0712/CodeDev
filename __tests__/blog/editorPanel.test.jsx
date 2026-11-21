// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render as rtlRender, screen, waitFor } from "@testing-library/react";

/** The editor panel: gauge, checklist focus, cover picker, and coverUrl on every draft save. */
const router = { push: vi.fn(), replace: vi.fn() };
let post = { id: "pst_1", title: "Hello", tags: ["frontend"], body: "text ![image](https://res.cloudinary.com/x/a.png)", status: "draft", coverUrl: "https://res.cloudinary.com/x/a.png" };
const upload = { mutateAsync: vi.fn() };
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
vi.mock("@/mutations/blog.mutation", () => ({ useCancelSchedule: () => ({ isPending: false, mutate: vi.fn() }), useCommitPost: () => mutation, useUploadBlogImage: () => upload }));
vi.mock("@/queries/blog.query", () => ({ blogQueries: { mine: () => ({ queryKey: ["mine"] }), post: () => ({ queryKey: ["post"] }) } }));
vi.mock("@tanstack/react-query", () => ({ useQuery: ({ queryKey }) => ({ isPending: false, isError: false, data: queryKey[0] === "mine" ? { trusted: true } : post }) }));

Element.prototype.hasPointerCapture ??= () => false;
Element.prototype.releasePointerCapture ??= () => {};
Element.prototype.scrollIntoView ??= () => {};

const { default: ReadinessCard } = await import("@/components/blog/readinessCard");
const { default: CoverPicker } = await import("@/components/blog/coverPicker");
const { default: PostEditor } = await import("@/components/blog/postEditor");
const { TooltipProvider } = await import("@/components/shadcn/tooltip");
// The app mounts one TooltipProvider for the whole tree (contexts/providers.jsx).
const render = (ui) => rtlRender(<TooltipProvider>{ui}</TooltipProvider>);

afterEach(() => { cleanup(); localStorage.clear(); mutation.mutate.mockClear(); actions.saveDraftAction.mockClear(); });

const result = {
    score: 35,
    checks: [
        { id: "title", weight: 20, passed: false },
        { id: "tags", weight: 15, passed: true },
    ],
};

describe("ReadinessCard", () => {
    it("labels the gauge with the score", () => {
        render(<ReadinessCard result={result} onFix={() => {}} />);
        expect(screen.getByRole("img").getAttribute("aria-label")).toContain("35");
    });

    it("always draws the score arc, so it can sweep from 0", async () => {
        const { container } = render(<ReadinessCard result={{ ...result, score: 0 }} onFix={() => {}} />);
        expect(container.querySelector("path[data-arc]")).not.toBeNull();
        cleanup();
        const view = render(<ReadinessCard result={result} onFix={() => {}} />);
        const arc = view.container.querySelector("path[data-arc]");
        await waitFor(() => expect(arc.getAttribute("stroke-dasharray")).toBe("35 100"));
    });

    it("marks the card ready at a score of 80 or more", () => {
        const { container, rerender } = render(<ReadinessCard result={{ ...result, score: 79 }} onFix={() => {}} />);
        expect(container.querySelector("section").hasAttribute("data-ready")).toBe(false);
        rerender(<TooltipProvider><ReadinessCard result={{ ...result, score: 80 }} onFix={() => {}} /></TooltipProvider>);
        expect(container.querySelector("section").hasAttribute("data-ready")).toBe(true);
        expect(container.querySelector("path[data-arc]").getAttribute("class")).toContain("stroke-success");
    });

    it("a failed row asks to fix its field; a passed row is not a button", () => {
        const onFix = vi.fn();
        render(<ReadinessCard result={result} onFix={onFix} />);
        expect(screen.getAllByRole("button")).toHaveLength(1);
        fireEvent.click(screen.getByRole("button", { name: /title/i }));
        expect(onFix).toHaveBeenCalledWith("title");
    });
});

describe("CoverPicker", () => {
    const images = ["https://res.cloudinary.com/x/a.png", "https://res.cloudinary.com/x/b.png"];

    it("is a Field group named by its label and described by the note", () => {
        render(<CoverPicker value={null} bodyImages={[]} onChange={() => {}} onUpload={() => {}} />);
        const group = screen.getByRole("group", { name: "Cover image" });
        expect(group.getAttribute("data-slot")).toBe("field");
        expect(group.querySelector("[data-slot=field-description]").textContent).toBe("Shown at the top of the post and on the Blog page");
        expect(screen.getByRole("button", { name: "Upload" })).toBeTruthy();
    });

    it("picks a body image and removes the cover", () => {
        const onChange = vi.fn();
        render(<CoverPicker value={images[0]} bodyImages={images} onChange={onChange} onUpload={() => {}} />);
        fireEvent.click(screen.getByRole("button", { name: "Use image 2 as cover" }));
        expect(onChange).toHaveBeenLastCalledWith(images[1]);
        fireEvent.click(screen.getByRole("button", { name: "Remove" }));
        expect(onChange).toHaveBeenLastCalledWith(null);
    });
});

describe("PostEditor panel", () => {
    it("clicking the failed title row focuses the title", async () => {
        post = { ...post, title: "Short", coverUrl: null };
        render(<PostEditor id="pst_1" />);
        fireEvent.click(screen.getByRole("button", { name: /title/i, description: "" }));
        await waitFor(() => expect(document.activeElement).toBe(document.getElementById("post-title")));
    });

    it("a body fix from the Preview tab goes back to Write and focuses the body", async () => {
        post = { ...post, title: "Hello", coverUrl: null };
        render(<PostEditor id="pst_1" />);
        fireEvent.mouseDown(screen.getAllByRole("tab", { name: "Preview" })[0], { button: 0 });
        expect(screen.queryByLabelText("Post body in Markdown")).toBeNull();
        fireEvent.click(screen.getByRole("button", { name: /Two or more headings/ }));
        await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText("Post body in Markdown")));
    });

    it("the full-width Write/Preview row below md switches the tab like the toolbar's", () => {
        post = { ...post, title: "Hello", coverUrl: null };
        render(<PostEditor id="pst_1" />);
        const previews = screen.getAllByRole("tab", { name: "Preview" });
        expect(previews).toHaveLength(2);
        fireEvent.mouseDown(previews[1], { button: 0 });
        expect(screen.queryByLabelText("Post body in Markdown")).toBeNull();
        // Both copies follow the one state.
        for (const tab of screen.getAllByRole("tab", { name: "Preview" })) expect(tab.getAttribute("aria-selected")).toBe("true");
    });

    it("the readiness bar below lg shows the score and opens the panel Sheet", async () => {
        post = { ...post, title: "Hello", coverUrl: null };
        render(<PostEditor id="pst_1" />);
        const bar = screen.getByRole("button", { name: /^Check \(\d+\)$/ });
        expect(bar.textContent).toMatch(/\d+ of 100/);
        // jsdom has no matchMedia, so the inline panel is assumed: the bar's click is the panel toggle, here closing it.
        expect(screen.getByRole("complementary", { name: "Post checks" })).toBeTruthy();
        fireEvent.click(bar);
        await waitFor(() => expect(screen.queryByRole("complementary", { name: "Post checks" })).toBeNull());
    });

    it("saving waits for a cover upload", () => {
        post = { ...post, title: "Hello", coverUrl: null };
        upload.mutateAsync.mockReturnValueOnce(new Promise(() => {}));
        render(<PostEditor id="pst_1" />);
        const input = screen.getByRole("button", { name: "Upload" }).closest("[data-slot=field]").querySelector("input[type=file]");
        fireEvent.change(input, { target: { files: [new File(["x"], "a.png", { type: "image/png" })] } });
        expect(screen.getByRole("button", { name: "Save draft" }).disabled).toBe(true);
        expect(screen.getByRole("button", { name: "Publish" }).disabled).toBe(true);
    });

    it("sends the loaded coverUrl with a draft save, null once removed", async () => {
        post = { ...post, title: "Hello", coverUrl: "https://res.cloudinary.com/x/a.png" };
        render(<PostEditor id="pst_1" />);
        fireEvent.click(screen.getByRole("button", { name: "Save draft" }));
        await waitFor(() => expect(actions.saveDraftAction).toHaveBeenCalledTimes(1));
        expect(actions.saveDraftAction.mock.calls[0][0]).toMatchObject({ id: "pst_1", coverUrl: "https://res.cloudinary.com/x/a.png" });
        await screen.findByText(/^Saved /);
        fireEvent.click(screen.getByRole("button", { name: "Remove" }));
        fireEvent.click(screen.getByRole("button", { name: "Save draft" }));
        await waitFor(() => expect(actions.saveDraftAction).toHaveBeenCalledTimes(2));
        expect(actions.saveDraftAction.mock.calls[1][0].coverUrl).toBeNull();
    });
});

describe("closed panel", () => {
    it("opens for a missing tag on publish and shows the error", async () => {
        localStorage.setItem("blog.editor.panel", "closed");
        post = { id: "pst_1", title: "Hello", tags: [], body: "text", status: "draft", coverUrl: null };
        render(<PostEditor id="pst_1" />);
        expect(screen.queryByLabelText("Tags")).toBeNull();
        fireEvent.click(screen.getByRole("button", { name: "Publish" }));
        expect(screen.getByText("Add at least one tag")).toBeTruthy();
        await waitFor(() => expect(document.activeElement).toBe(document.getElementById("post-tags")));
        localStorage.removeItem("blog.editor.panel");
    });

    it("shows a rejected notice on mount even when the panel was closed", () => {
        localStorage.setItem("blog.editor.panel", "closed");
        post = { id: "pst_1", title: "Hello", tags: ["frontend"], body: "text", status: "rejected", rejectReason: "Off topic", coverUrl: null };
        render(<PostEditor id="pst_1" />);
        expect(screen.getByRole("status").textContent).toContain("Off topic");
        localStorage.removeItem("blog.editor.panel");
    });
});

describe("below lg", () => {
    const original = window.matchMedia;
    const narrow = () => { window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} }); };
    afterEach(() => { window.matchMedia = original; localStorage.removeItem("blog.editor.panel"); });

    it("a missing tag on publish opens the Sheet with the tag error", async () => {
        narrow();
        post = { id: "pst_1", title: "Hello", tags: [], body: "text", status: "draft", coverUrl: null };
        render(<PostEditor id="pst_1" />);
        expect(screen.queryByLabelText("Tags")).toBeNull();
        fireEvent.click(screen.getByRole("button", { name: "Publish" }));
        expect(await screen.findByText("Add at least one tag")).toBeTruthy();
        await waitFor(() => expect(document.activeElement).toBe(document.getElementById("post-tags")));
    });

    it("closing the Sheet returns focus to the Check button", async () => {
        narrow();
        post = { id: "pst_1", title: "Hello", tags: ["frontend"], body: "text", status: "draft", coverUrl: null };
        render(<PostEditor id="pst_1" />);
        const check = screen.getByRole("button", { name: /^Check/ });
        fireEvent.click(check);
        fireEvent.click(await screen.findByRole("button", { name: "Close" }));
        await waitFor(() => expect(document.activeElement).toBe(check));
    });
});

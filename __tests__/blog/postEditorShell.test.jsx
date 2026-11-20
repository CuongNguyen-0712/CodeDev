// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render as rtlRender, screen } from "@testing-library/react";

/** The full-screen editor: leave guard on the close button, dirty state after a save, block-type select. */
const router = { push: vi.fn(), replace: vi.fn() };
const draft = { id: "pst_1", title: "Hello", tags: ["frontend"], body: "line", status: "draft" };
const mutation = { isPending: false, mutate: vi.fn((_, options) => options.onSuccess({ id: "pst_1", status: "draft" })) };

vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("next/dynamic", () => ({ default: () => () => null }));
vi.mock("@/contexts/appContext", () => ({ useApp: () => ({ showAlert: vi.fn() }) }));
vi.mock("@/components/ui/level", () => ({ announceRewards: vi.fn() }));
vi.mock("@/mutations/blog.mutation", () => ({ useCreatePost: () => mutation, useUpdatePost: () => mutation, useUploadBlogImage: () => ({ mutateAsync: vi.fn() }) }));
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

afterEach(() => { cleanup(); router.push.mockClear(); mutation.mutate.mockClear(); });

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

    it("stops asking once the draft is saved", () => {
        render(<PostEditor id="pst_1" />);
        edit();
        fireEvent.click(screen.getByRole("button", { name: "Save draft" }));
        expect(mutation.mutate).toHaveBeenCalledTimes(1);
        expect(screen.getByRole("link", { name: "Close" })).toBeTruthy();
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
    it("keeps the save status in the accessibility tree at every width", () => {
        render(<PostEditor id="pst_1" />);
        edit();
        const status = screen.getByText("Unsaved changes");
        expect(status.className).toMatch(/(^| )sr-only( |$)/);
        expect(status.className).toContain("md:not-sr-only");
        expect(status.className).not.toMatch(/(^| )hidden( |$)/);
    });

    it("icon buttons are named by aria-label and carry a Tooltip, not a title", () => {
        render(<PostEditor id="pst_1" />);
        for (const name of ["Close", "Bold", "Add image"]) {
            const control = screen.getAllByRole(name === "Close" ? "link" : "button", { name })[0];
            expect(control.hasAttribute("title")).toBe(false);
            expect(control.getAttribute("data-state")).toBe("closed"); // set by TooltipTrigger
        }
        expect(document.querySelector("[title]")).toBeNull();
    });
});

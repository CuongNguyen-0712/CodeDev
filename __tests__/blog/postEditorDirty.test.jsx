// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render as rtlRender, screen } from "@testing-library/react";

/** A loaded post is not dirty: the status stays quiet and no beforeunload guard is armed. */
const post = { id: "pst_1", title: "Hello", tags: ["frontend"], body: "line one\r\nline two\r\n", coverUrl: undefined, status: "draft" };

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));
vi.mock("next/dynamic", () => ({ default: () => () => null }));
vi.mock("@/contexts/appContext", () => ({ useApp: () => ({ showAlert: vi.fn() }) }));
vi.mock("@/components/ui/level", () => ({ announceRewards: vi.fn() }));
vi.mock("@/mutations/blog.mutation", () => ({ useCreatePost: () => ({}), useUpdatePost: () => ({}), useUploadBlogImage: () => ({ mutateAsync: vi.fn() }) }));
vi.mock("@/queries/blog.query", () => ({ blogQueries: { mine: () => ({ queryKey: ["mine"] }), post: () => ({ queryKey: ["post"] }) } }));
vi.mock("@tanstack/react-query", () => ({ useQuery: ({ queryKey }) => ({ isPending: false, isError: false, data: queryKey[0] === "mine" ? { trusted: true } : post }) }));

Element.prototype.hasPointerCapture ??= () => false;
Element.prototype.releasePointerCapture ??= () => {};
Element.prototype.scrollIntoView ??= () => {};

const { default: PostEditor } = await import("@/components/blog/postEditor");
const { TooltipProvider } = await import("@/components/shadcn/tooltip");

afterEach(cleanup);

describe("loaded post", () => {
    it("is not dirty and arms no beforeunload guard", () => {
        const add = vi.spyOn(window, "addEventListener");
        rtlRender(<TooltipProvider><PostEditor id="pst_1" /></TooltipProvider>);
        expect(screen.queryByText("Unsaved changes")).toBeNull();
        expect(add.mock.calls.some(([type]) => type === "beforeunload")).toBe(false);
        add.mockRestore();
    });

    it("is clean again after the body is edited back to the loaded text (CRLF is normalised)", () => {
        rtlRender(<TooltipProvider><PostEditor id="pst_1" /></TooltipProvider>);
        const body = screen.getByLabelText("Post body in Markdown");
        fireEvent.change(body, { target: { value: "x" } });
        expect(screen.getByText("Unsaved changes")).toBeTruthy();
        fireEvent.change(body, { target: { value: "line one\nline two\n" } });
        expect(screen.queryByText("Unsaved changes")).toBeNull();
    });
});

// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

/**
 * Feed and post-page actions with their real query hooks; the session, router, alert and API client are replaced.
 * Live counts come from the shared feed-state query, and a failed read never leaves a control disabled.
 */
const session = { status: "authenticated", data: { user: { id: "usr_me" } } };
vi.mock("next-auth/react", () => ({ useSession: () => session }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/contexts/appContext", () => ({ useApp: () => ({ showAlert: vi.fn() }) }));

const api = { getFeedState: vi.fn(), getViewer: vi.fn() };
vi.mock("@/clients/blog.client", () => ({ blogClient: new Proxy({}, { get: (_, name) => (...args) => api[name]?.(...args) }) }));

const setPostLikeAction = vi.fn();
const addCommentAction = vi.fn();
vi.mock("@/actions/blog.actions", () => ({
    setPostLikeAction: (...args) => setPostLikeAction(...args),
    addCommentAction: (...args) => addCommentAction(...args),
}));

const uploadBlogImageAction = vi.fn();
vi.mock("@/actions/upload.actions", () => ({ uploadBlogImageAction: (...a) => uploadBlogImageAction(...a) }));

const { CommentButton, LikeButton, default: PostActions } = await import("@/components/blog/postActions");
const { TooltipProvider } = await import("@/components/shadcn/tooltip");
const { useAddComment, useUploadBlogImage } = await import("@/mutations/blog.mutation");
const { blogKeys } = await import("@/keys/blog.keys");

afterEach(() => { cleanup(); Object.values(api).forEach((fn) => fn.mockReset()); setPostLikeAction.mockReset(); addCommentAction.mockReset(); uploadBlogImageAction.mockReset(); });

const newClient = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });
const wrap = (ui, client = newClient()) => render(<QueryClientProvider client={client}><TooltipProvider>{ui}</TooltipProvider></QueryClientProvider>);
const like = () => screen.getByRole("button", { name: /Like/ });

describe("feed actions", () => {
    it("Like and Comment show the live counts of the shared query", async () => {
        api.getFeedState.mockResolvedValue({ ids: ["pst_a"], counts: { pst_a: { likeCount: 7, commentCount: 3 } } });
        wrap(<>
            <LikeButton postId="pst_a" pageIds={["pst_a"]} likeCount={1} authorId="usr_other" />
            <CommentButton postId="pst_a" pageIds={["pst_a"]} slug="a-post" commentCount={0} />
        </>);
        await waitFor(() => expect(like().textContent).toBe("7"));
        expect(like().getAttribute("aria-pressed")).toBe("true");
        expect(screen.getByRole("link").textContent).toBe("3");
        expect(api.getFeedState).toHaveBeenCalledTimes(1);
    });

    it("your own post shows its likes as text, not as a button", async () => {
        api.getFeedState.mockResolvedValue({ ids: [], counts: { pst_a: { likeCount: 4, commentCount: 0 } } });
        wrap(<LikeButton postId="pst_a" pageIds={["pst_a"]} likeCount={0} authorId="usr_me" />);
        await waitFor(() => expect(screen.getByText("4 likes on your post")).toBeTruthy());
        expect(screen.queryByRole("button")).toBeNull();
    });

    it("Like stays enabled while its request is pending, and a second click sends nothing", async () => {
        api.getFeedState.mockResolvedValue({ ids: [], counts: { pst_a: { likeCount: 2, commentCount: 0 } } });
        let finish;
        setPostLikeAction.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
        wrap(<LikeButton postId="pst_a" pageIds={["pst_a"]} likeCount={0} authorId="usr_other" />);
        await waitFor(() => expect(like().textContent).toBe("2"));

        fireEvent.click(like());
        await waitFor(() => expect(setPostLikeAction).toHaveBeenCalledTimes(1));
        // Optimistic and never dimmed: no `disabled`, which would drop the heart to half opacity.
        expect(like().disabled).toBe(false);
        expect(like().getAttribute("aria-pressed")).toBe("true");
        expect(like().textContent).toBe("3");

        fireEvent.click(like());
        expect(setPostLikeAction).toHaveBeenCalledTimes(1);
        await act(async () => finish({ success: true, data: { liked: true, likeCount: 3 } }));
    });

    it("a click before the feed state arrives does nothing", async () => {
        api.getFeedState.mockReturnValue(new Promise(() => { }));
        wrap(<LikeButton postId="pst_a" pageIds={["pst_a"]} likeCount={2} authorId="usr_other" />);
        expect(like().disabled).toBe(false);
        fireEvent.click(like());
        expect(setPostLikeAction).not.toHaveBeenCalled();
        expect(like().getAttribute("aria-pressed")).toBe("false");
    });

    it("a failed feed read leaves Like not liked and enabled", async () => {
        api.getFeedState.mockRejectedValue(new Error("down"));
        wrap(<LikeButton postId="pst_a" pageIds={["pst_a"]} likeCount={2} authorId="usr_other" />);
        await waitFor(() => expect(like().disabled).toBe(false));
        expect(like().getAttribute("aria-pressed")).toBe("false");
        expect(like().textContent).toBe("2");
    });

    it("a failed viewer read on the post page enables Like and shows Report", async () => {
        api.getViewer.mockRejectedValue(new Error("down"));
        wrap(<PostActions postId="pst_a" likeCount={2} commentCount={0} />);
        await waitFor(() => expect(screen.getByRole("button", { name: /Report/ })).toBeTruthy());
        expect(like().disabled).toBe(false);
    });

    it("the bar is one row: Like and Comment, then Share (below lg only) and Report, Report even before the viewer read settles", () => {
        api.getViewer.mockReturnValue(new Promise(() => { }));
        wrap(<PostActions postId="pst_a" slug="hello" title="Hello" likeCount={2} commentCount={1} />);
        const report = screen.getByRole("button", { name: /Report/ });
        const share = screen.getByRole("button", { name: "Share" });
        expect(share.className).toContain("lg:hidden");
        expect(report.parentElement).toBe(share.parentElement);
        const bar = report.parentElement.parentElement;
        expect(bar.className).toContain("border-t");
        expect(bar.className).not.toContain("border-b");
        expect(bar.contains(like())).toBe(true);
    });

    it("hides Report on your own post", async () => {
        api.getViewer.mockResolvedValue({ likeCount: 2, commentCount: 0, liked: false, reported: false, own: true });
        wrap(<PostActions postId="pst_a" likeCount={2} commentCount={0} />);
        await waitFor(() => expect(screen.queryByRole("button", { name: /Report/ })).toBeNull());
    });

    it("a post you already reported shows Reported as text", async () => {
        api.getViewer.mockResolvedValue({ likeCount: 2, commentCount: 0, liked: false, reported: true, own: false });
        wrap(<PostActions postId="pst_a" likeCount={2} commentCount={0} />);
        await waitFor(() => expect(screen.getByText("Reported")).toBeTruthy());
        expect(screen.queryByRole("button", { name: /Report/ })).toBeNull();
    });
});

describe("useAddComment", () => {
    const comment = { id: "pcm_new", body: "Hi" };
    const run = async (client) => {
        addCommentAction.mockResolvedValue({ success: true, data: comment });
        const { result } = renderHook(() => useAddComment("pst_a"), { wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider> });
        await act(() => result.current.mutateAsync("Hi"));
    };

    it("puts the comment on top of the cached first page", async () => {
        const client = newClient();
        client.setQueryData(blogKeys.comments("pst_a"), { pages: [{ items: [{ id: "pcm_old" }] }], pageParams: [undefined] });
        await run(client);
        expect(client.getQueryData(blogKeys.comments("pst_a")).pages[0].items.map((c) => c.id)).toEqual(["pcm_new", "pcm_old"]);
    });

    it("invalidates the list when nothing is cached", async () => {
        const client = newClient();
        const invalidate = vi.spyOn(client, "invalidateQueries");
        await run(client);
        expect(client.getQueryData(blogKeys.comments("pst_a"))).toBeUndefined();
        expect(invalidate).toHaveBeenCalledWith({ queryKey: blogKeys.comments("pst_a") });
    });
});

describe("useUploadBlogImage", () => {
    const hook = () => renderHook(() => useUploadBlogImage(), { wrapper: ({ children }) => <QueryClientProvider client={newClient()}>{children}</QueryClientProvider> });

    it("refuses an image over 5 MB before anything is sent", async () => {
        const { result } = hook();
        const big = new File([new Uint8Array(5 * 1024 * 1024 + 1)], "big.png", { type: "image/png" });
        await expect(result.current.mutateAsync(big)).rejects.toMatchObject({ message: "Images can be at most 5 MB", status: 413 });
        expect(uploadBlogImageAction).not.toHaveBeenCalled();
    });

    it("sends the file as form data and returns the stored image", async () => {
        uploadBlogImageAction.mockResolvedValue({ success: true, data: { url: "https://img/x.png", width: 1, height: 1 } });
        const { result } = hook();
        expect(await result.current.mutateAsync(new File(["x"], "x.png", { type: "image/png" }))).toEqual({ url: "https://img/x.png", width: 1, height: 1 });
        expect(uploadBlogImageAction.mock.calls[0][0].get("file")).toBeInstanceOf(File);
    });
});

describe("like pop", () => {
    const heart = () => like().querySelector("svg");
    const popping = (svg) => (svg.getAttribute("class") || "").split(/\s+/).includes("animate-pop");
    // React binds the prefixed name in jsdom (its style has WebkitAnimation); browsers fire the plain event.
    const endAnimation = (node) => fireEvent(node, new Event("webkitAnimationEnd", { bubbles: true }));

    it("the heart pops once when a press turns the like on, not on load", async () => {
        api.getFeedState.mockResolvedValue({ ids: [], counts: { pst_a: { likeCount: 2, commentCount: 0 } } });
        setPostLikeAction.mockReturnValue(new Promise(() => { }));
        wrap(<LikeButton postId="pst_a" pageIds={["pst_a"]} likeCount={0} authorId="usr_other" />);
        await waitFor(() => expect(like().textContent).toBe("2"));
        expect(popping(heart())).toBe(false);

        fireEvent.click(like());
        expect(popping(heart())).toBe(true);
        endAnimation(heart());
        expect(popping(heart())).toBe(false);
    });

    it("does not pop on unlike, nor for a like that was already on", async () => {
        api.getFeedState.mockResolvedValue({ ids: ["pst_a"], counts: { pst_a: { likeCount: 5, commentCount: 0 } } });
        setPostLikeAction.mockReturnValue(new Promise(() => { }));
        wrap(<LikeButton postId="pst_a" pageIds={["pst_a"]} likeCount={0} authorId="usr_other" />);
        await waitFor(() => expect(like().getAttribute("aria-pressed")).toBe("true"));
        expect(popping(heart())).toBe(false);

        fireEvent.click(like());
        expect(like().getAttribute("aria-pressed")).toBe("false");
        expect(popping(heart())).toBe(false);
    });
});

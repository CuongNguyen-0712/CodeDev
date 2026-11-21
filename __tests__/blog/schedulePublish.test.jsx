// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render as rtlRender, screen, waitFor, within } from "@testing-library/react";

/** The editor's schedule dialog, the first-publish confirm and the scheduled post's menu. */
const showAlert = vi.fn();
const router = { push: vi.fn(), replace: vi.fn() };
let post;
let trusted = true;
const mutation = { isPending: false, mutate: vi.fn((_, options) => options.onSuccess({ id: "pst_1", status: "scheduled" })) };
const cancel = { isPending: false, mutate: vi.fn((_, options) => options.onSuccess({ status: "draft" })) };
const actions = vi.hoisted(() => ({
    createDraftAction: vi.fn(),
    saveDraftAction: vi.fn(async () => ({ success: true, data: { version: 2, savedAt: "2026-11-20T09:00:00.000Z" } })),
    commitPostAction: vi.fn(),
}));

vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("next/dynamic", () => ({ default: () => () => null }));
vi.mock("@/contexts/appContext", () => ({ useApp: () => ({ showAlert }) }));
vi.mock("@/components/ui/level", () => ({ announceRewards: vi.fn() }));
vi.mock("@/actions/blog.actions", () => actions);
vi.mock("@/lib/blog/draftStore", () => ({ readLocalDraft: async () => null, writeLocalDraft: async () => {}, deleteLocalDraft: async () => {}, moveLocalDraft: async () => {} }));
vi.mock("@/mutations/blog.mutation", () => ({ useCommitPost: () => mutation, useCancelSchedule: () => cancel, useUploadBlogImage: () => ({ mutateAsync: vi.fn() }) }));
vi.mock("@/queries/blog.query", () => ({ blogQueries: { mine: () => ({ queryKey: ["mine"] }), post: () => ({ queryKey: ["post"] }) } }));
vi.mock("@tanstack/react-query", () => ({ useQuery: ({ queryKey }) => ({ isPending: false, isError: false, data: queryKey[0] === "mine" ? { trusted } : post }) }));

const { default: PostEditor } = await import("@/components/blog/postEditor");
const { TooltipProvider } = await import("@/components/shadcn/tooltip");
const render = (ui) => rtlRender(<TooltipProvider>{ui}</TooltipProvider>);

const openMenu = () => fireEvent.keyDown(screen.getByRole("button", { name: "Publish options" }), { key: "Enter" });

Element.prototype.hasPointerCapture ??= () => false;
Element.prototype.releasePointerCapture ??= () => {};
Element.prototype.scrollIntoView ??= () => {};

beforeEach(() => {
    trusted = true;
    post = { id: "pst_1", status: "draft", draft: { title: "Hello", body: "text", tags: ["frontend"], coverUrl: null, version: 1, committedVersion: 0 } };
});
afterEach(() => { cleanup(); [showAlert, router.push, mutation.mutate, cancel.mutate].forEach((fn) => fn.mockClear()); });

describe("schedule", () => {
    it("a preset commits with scheduleAt in the browser zone", async () => {
        render(<PostEditor id="pst_1" />);
        openMenu();
        fireEvent.click(await screen.findByRole("menuitem", { name: "Schedule…" }));
        const dialog = await screen.findByRole("dialog", { name: "Schedule this post" });
        // The time zone comes from the browser, never a fixed one.
        expect(within(dialog).getByText(`Time zone: ${Intl.DateTimeFormat().resolvedOptions().timeZone}`)).toBeTruthy();
        expect(within(dialog).getByText("Pick a day and time")).toBeTruthy();
        expect(within(dialog).getByRole("button", { name: "Schedule" }).disabled).toBe(true);

        fireEvent.click(within(dialog).getByRole("button", { name: "Tomorrow 09:00" }));
        const tomorrow = new Date();
        tomorrow.setDate(tomorrow.getDate() + 1);
        tomorrow.setHours(9, 0, 0, 0);
        expect(within(dialog).getByRole("button", { name: "Tomorrow 09:00" }).getAttribute("aria-pressed")).toBe("true");
        expect(within(dialog).getByText(/^Publishes /)).toBeTruthy();
        fireEvent.click(within(dialog).getByRole("button", { name: "Schedule" }));
        await waitFor(() => expect(mutation.mutate).toHaveBeenCalledTimes(1));
        expect(mutation.mutate.mock.calls[0][0]).toMatchObject({ id: "pst_1", submit: true, scheduleAt: tomorrow.toISOString() });
    });

    it("a time less than 5 minutes ahead is refused", async () => {
        vi.useFakeTimers({ toFake: ["Date"] });
        vi.setSystemTime(new Date(2026, 10, 20, 10, 30));
        try {
            render(<PostEditor id="pst_1" />);
            openMenu();
            fireEvent.click(await screen.findByRole("menuitem", { name: "Schedule…" }));
            const dialog = await screen.findByRole("dialog", { name: "Schedule this post" });
            // Today is allowed from 10:35; the hour Select then moves it back to 09:35.
            fireEvent.click(within(dialog).getByRole("button", { name: /November 20th, 2026/ }));
            expect(within(dialog).getByRole("button", { name: "Schedule" }).disabled).toBe(false);
            fireEvent.keyDown(within(dialog).getByRole("combobox", { name: "Hour" }), { key: "Enter" });
            fireEvent.click(await screen.findByRole("option", { name: "09" }));
            expect(within(dialog).getByText("Pick a time at least 5 minutes from now.")).toBeTruthy();
            expect(within(dialog).getByRole("button", { name: "Schedule" }).disabled).toBe(true);
            // Days before today cannot be picked at all.
            expect(within(dialog).getByRole("button", { name: /November 19th, 2026/ }).disabled).toBe(true);
        } finally {
            vi.useRealTimers();
        }
    });

    it("tells an untrusted author the post is reviewed first", async () => {
        trusted = false;
        render(<PostEditor id="pst_1" />);
        openMenu();
        fireEvent.click(await screen.findByRole("menuitem", { name: "Schedule…" }));
        const dialog = await screen.findByRole("dialog", { name: "Schedule this post" });
        expect(within(dialog).getByText(/needs review/)).toBeTruthy();
    });

    it("a scheduled post shows its time, Change time and Cancel schedule", async () => {
        post = { ...post, status: "scheduled", scheduledAt: "2030-01-02T03:04:00.000Z", publishedAt: null };
        render(<PostEditor id="pst_1" />);
        expect(screen.getByText(/^Publishes /)).toBeTruthy();
        openMenu();
        expect(await screen.findByRole("menuitem", { name: "Change time" })).toBeTruthy();
        fireEvent.click(screen.getByRole("menuitem", { name: "Cancel schedule" }));
        fireEvent.click(await screen.findByRole("button", { name: "Cancel schedule" }));
        await waitFor(() => expect(cancel.mutate).toHaveBeenCalledWith({ id: "pst_1" }, expect.anything()));
    });
});

describe("publish confirm", () => {
    it("the first publish asks first, with the summary", async () => {
        render(<PostEditor id="pst_1" />);
        fireEvent.click(screen.getByRole("button", { name: "Publish" }));
        const dialog = await screen.findByRole("dialog", { name: "Publish this post?" });
        expect(mutation.mutate).not.toHaveBeenCalled();
        expect(within(dialog).getByText("Hello")).toBeTruthy();
        expect(within(dialog).getByText("Frontend")).toBeTruthy();
        expect(within(dialog).getByText(/^Readiness \d+ out of 100$/)).toBeTruthy();
        fireEvent.click(within(dialog).getByRole("button", { name: "Publish" }));
        await waitFor(() => expect(mutation.mutate).toHaveBeenCalledTimes(1));
        expect(mutation.mutate.mock.calls[0][0]).toMatchObject({ submit: true });
    });

    it("a later Save changes does not ask", async () => {
        post = { ...post, status: "published", publishedAt: "2026-01-01T00:00:00.000Z", draft: { ...post.draft, committedVersion: 1 } };
        render(<PostEditor id="pst_1" />);
        fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
        await waitFor(() => expect(mutation.mutate).toHaveBeenCalledTimes(1));
        expect(screen.queryByRole("dialog")).toBeNull();
    });
});

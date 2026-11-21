// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render as rtlRender, screen, waitFor, within } from "@testing-library/react";

/** The editor announces the publish reward instead of the plain alert; the hooks, router and level module are replaced. */
const showAlert = vi.fn();
const announceRewards = vi.fn();
const router = { push: vi.fn(), replace: vi.fn() };
const draft = { id: "pst_1", title: "Hello", tags: ["frontend"], body: "text", status: "draft" };
// Each mutate resolves through the options it is given, like react-query does.
let result;
const mutation = { isPending: false, mutate: vi.fn((_, options) => options.onSuccess(result)) };
const actions = vi.hoisted(() => ({
    createDraftAction: vi.fn(async () => ({ success: true, data: { id: "pst_1", version: 1 } })),
    saveDraftAction: vi.fn(async () => ({ success: true, data: { version: 2, savedAt: "2026-11-20T09:00:00.000Z" } })),
    commitPostAction: vi.fn(),
}));

vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("next/dynamic", () => ({ default: () => () => null }));
vi.mock("@/contexts/appContext", () => ({ useApp: () => ({ showAlert }) }));
vi.mock("@/components/ui/level", () => ({ announceRewards }));
vi.mock("@/actions/blog.actions", () => actions);
vi.mock("@/lib/blog/draftStore", () => ({ readLocalDraft: async () => null, writeLocalDraft: async () => {}, deleteLocalDraft: async () => {}, moveLocalDraft: async () => {} }));
vi.mock("@/mutations/blog.mutation", () => ({ useCancelSchedule: () => ({ isPending: false, mutate: vi.fn() }), useCommitPost: () => mutation, useUploadBlogImage: () => ({ mutateAsync: vi.fn() }) }));
vi.mock("@/queries/blog.query", () => ({ blogQueries: { mine: () => ({ queryKey: ["mine"] }), post: () => ({ queryKey: ["post"] }) } }));
vi.mock("@tanstack/react-query", () => ({ useQuery: ({ queryKey }) => ({ isPending: false, isError: false, data: queryKey[0] === "mine" ? { trusted: true } : draft }) }));

const { default: PostEditor } = await import("@/components/blog/postEditor");
const { TooltipProvider } = await import("@/components/shadcn/tooltip");
// The app mounts one TooltipProvider for the whole tree (contexts/providers.jsx).
const render = (ui) => rtlRender(<TooltipProvider>{ui}</TooltipProvider>);

beforeEach(() => { mutation.mutate.mockClear(); });
afterEach(() => { cleanup(); [showAlert, announceRewards, router.push, router.replace].forEach((fn) => fn.mockClear()); });

const rewards = { awardedExp: 20, level: 2, previousLevel: 1 };
const publish = () => fireEvent.click(screen.getByRole("button", { name: "Publish" }));
// A never-published post confirms its summary before the commit goes out.
const publishConfirmed = async () => {
    publish();
    const dialog = await screen.findByRole("dialog", { name: "Publish this post?" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Publish" }));
};
const fill = () => {
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Hello" } });
    fireEvent.click(screen.getByRole("button", { name: "Frontend" }));
};

describe("missing fields", () => {
    it("are reported on the field, with focus on the first one, and nothing is sent", () => {
        render(<PostEditor />);
        publish();
        const title = screen.getByLabelText("Title");
        expect(screen.getByText("Add a title")).toBeTruthy();
        expect(screen.getByText("Add at least one tag")).toBeTruthy();
        expect(title.getAttribute("aria-invalid")).toBe("true");
        expect(document.activeElement).toBe(title);
        expect(mutation.mutate).not.toHaveBeenCalled();
        expect(showAlert).not.toHaveBeenCalled();

        // Typing the title clears its error; the tag error stays until a tag is added.
        fireEvent.change(title, { target: { value: "Hello" } });
        expect(screen.queryByText("Add a title")).toBeNull();
        expect(screen.getByText("Add at least one tag")).toBeTruthy();
        fireEvent.click(screen.getByRole("button", { name: "Frontend" }));
        expect(screen.queryByText("Add at least one tag")).toBeNull();
    });

    it("tags are the majors as toggle chips, up to 3, with a hint at the limit", () => {
        render(<PostEditor />);
        const group = screen.getByRole("group", { name: "Tags" });
        expect(group.id).toBe("post-tags");
        const chips = within(group).getAllByRole("button");
        expect(chips.map((chip) => chip.textContent)).toEqual(["Frontend", "Backend", "Mobile", "DevOps", "Cloud", "Database", "AI/ML", "Data", "Security", "Testing", "Algorithms", "Career"]);
        expect(chips.every((chip) => chip.getAttribute("aria-pressed") === "false")).toBe(true);

        for (const name of ["Database", "Frontend", "Career"]) fireEvent.click(within(group).getByRole("button", { name }));
        expect(within(group).getByRole("button", { name: "Database" }).getAttribute("aria-pressed")).toBe("true");
        expect(within(group).getByRole("button", { name: "Database" }).className).toContain("bg-amber-100");
        expect(screen.getByText("You picked 3. Remove one to pick another.")).toBeTruthy();
        expect(within(group).getByRole("button", { name: "Cloud" }).disabled).toBe(true);

        // Unpicking one frees the others again.
        fireEvent.click(within(group).getByRole("button", { name: "Frontend" }));
        expect(within(group).getByRole("button", { name: "Frontend" }).getAttribute("aria-pressed")).toBe("false");
        expect(within(group).getByRole("button", { name: "Cloud" }).disabled).toBe(false);
    });

    it("Add image is offered on the Write tab only", () => {
        render(<PostEditor />);
        expect(screen.getByRole("button", { name: "Add image" })).toBeTruthy();
        // Radix tabs switch on mouse down.
        fireEvent.mouseDown(screen.getAllByRole("tab", { name: "Preview" })[0], { button: 0 });
        expect(screen.queryByRole("button", { name: "Add image" })).toBeNull();
    });

    it("Preview shows the title as the post's heading, without the counter", () => {
        render(<PostEditor />);
        fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Hello" } });
        fireEvent.mouseDown(screen.getAllByRole("tab", { name: "Preview" })[0], { button: 0 });
        expect(screen.getByRole("heading", { level: 2, name: "Hello" })).toBeTruthy();
        expect(screen.queryByText("5/150")).toBeNull();
    });
});

describe("Markdown buttons", () => {
    it("insert at the caret and wrap a selection", async () => {
        render(<PostEditor />);
        const body = screen.getByLabelText("Post body in Markdown");
        fireEvent.change(body, { target: { value: "Intro" } });
        body.setSelectionRange(0, 5);
        fireEvent.click(screen.getByRole("button", { name: "Bold" }));
        expect(body.value).toBe("**Intro**");

        body.setSelectionRange(0, 0);
        fireEvent.click(screen.getByRole("button", { name: "Quote" }));
        expect(body.value).toBe("> **Intro**");

        body.setSelectionRange(body.value.length, body.value.length);
        fireEvent.click(screen.getByRole("button", { name: "Code block with a file name" }));
        expect(body.value).toBe("> **Intro**\n```js app.js\ncode\n```");
    });

    it("are off on the Preview tab", () => {
        render(<PostEditor />);
        fireEvent.mouseDown(screen.getAllByRole("tab", { name: "Preview" })[0], { button: 0 });
        expect(screen.getByRole("button", { name: "Bold" }).disabled).toBe(true);
    });
});

describe.each([
    ["create", undefined, () => fill()],
    ["update", "pst_1", () => {}],
])("%s", (_, id, prepare) => {
    it("announces EXP when the publish paid", async () => {
        result = { id: "pst_1", slug: "hello", status: "published", rewards };
        render(<PostEditor id={id} />);
        prepare();
        await publishConfirmed();
        await waitFor(() => expect(announceRewards).toHaveBeenCalledTimes(1));
        // The draft is committed by id at the version the autosave reached.
        expect(mutation.mutate.mock.calls[0][0]).toMatchObject({ id: "pst_1", submit: true, expectedVersion: expect.any(Number) });
        expect(announceRewards).toHaveBeenCalledWith(rewards, { title: "Post published", id: "blog-published:pst_1" });
        expect(showAlert).not.toHaveBeenCalledWith(200, expect.anything());
    });

    it("keeps the plain alert without rewards", async () => {
        result = { id: "pst_1", slug: "hello", status: "pending" };
        render(<PostEditor id={id} />);
        prepare();
        await publishConfirmed();
        await waitFor(() => expect(mutation.mutate).toHaveBeenCalledTimes(1));
        expect(announceRewards).not.toHaveBeenCalled();
        expect(showAlert).toHaveBeenCalledWith(200, "Post submitted");
    });
});

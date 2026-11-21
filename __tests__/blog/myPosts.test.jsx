// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

let mine = { data: { items: [] }, isPending: false, isError: false };
vi.mock("@tanstack/react-query", () => ({ useQuery: () => mine }));
vi.mock("@/queries/blog.query", () => ({ blogQueries: { mine: () => ({}) } }));
const archive = { mutate: vi.fn(), isPending: false };
const unarchive = { mutate: vi.fn(), isPending: false };
vi.mock("@/mutations/blog.mutation", () => ({
    useDeletePost: () => ({ mutate: vi.fn(), isPending: false }),
    useArchivePost: () => archive,
    useUnarchivePost: () => unarchive,
}));
vi.mock("@/contexts/appContext", () => ({ useApp: () => ({ showAlert: vi.fn() }) }));
vi.mock("@/i18n/navigation", () => ({ Link: ({ href, ...p }) => <a href={href} {...p} /> }));

const { default: MyPosts } = await import("@/components/blog/myPosts");

afterEach(cleanup);
const row = { id: "pst_a", slug: "a", title: "Hello", status: "draft", updatedAt: "2026-01-01T00:00:00Z", cover: null, tags: ["frontend"] };
const show = (p) => {
    mine = { data: { items: [{ ...row, ...p }] }, isPending: false, isError: false };
    return render(<MyPosts />);
};

describe("MyPosts rows", () => {
    it("without a cover shows the gradient tile", () => {
        const { container } = show();
        expect(container.querySelector("[data-cover-tile][aria-hidden='true'] svg")).not.toBeNull();
        expect(container.querySelector("img")).toBeNull();
    });
    it("sizes the tile and its icon for the thumbnail, and hides the tile on a phone", () => {
        const { container } = show();
        const tile = container.querySelector("[data-cover-tile]");
        expect(tile.classList.contains("w-16")).toBe(true);
        expect(tile.classList.contains("sm:w-24")).toBe(true);
        expect(tile.classList.contains("max-sm:hidden")).toBe(true);
        expect(tile.classList.contains("[&>svg]:size-5")).toBe(true);
    });
    it("with a cover shows the img", () => {
        const { container } = show({ cover: "https://x.test/a.png" });
        expect(container.querySelector("img").getAttribute("src")).toBe("https://x.test/a.png");
        expect(container.querySelector("img").parentElement.classList.contains("max-sm:hidden")).toBe(false);
    });
});

describe("MyPosts states", () => {
    it("a scheduled post shows its badge with the time", () => {
        const { container } = show({ status: "scheduled", scheduledAt: "2030-01-02T03:04:00.000Z" });
        expect(screen.getByText(/^Scheduled ·/)).toBeTruthy();
        expect(container.querySelector("time").getAttribute("dateTime")).toBe("2030-01-02T03:04:00.000Z");
    });
    it("a pending post with a schedule shows the time too", () => {
        const { container } = show({ status: "pending", scheduledAt: "2030-01-02T03:04:00.000Z" });
        expect(container.querySelector("time").getAttribute("dateTime")).toBe("2030-01-02T03:04:00.000Z");
    });
    it("a published post can be archived after a confirm", () => {
        show({ status: "published", title: "Live one" });
        fireEvent.click(screen.getAllByRole("button", { name: 'Archive "Live one"' })[0]);
        fireEvent.click(screen.getByRole("button", { name: "Archive" }));
        expect(archive.mutate).toHaveBeenCalledWith({ id: "pst_a" }, expect.anything());
    });
    it("an archived post shows its badge and is restored without a confirm", () => {
        show({ status: "archived", title: "Old one" });
        expect(screen.getByText("Archived")).toBeTruthy();
        fireEvent.click(screen.getAllByRole("button", { name: 'Restore "Old one"' })[0]);
        expect(unarchive.mutate).toHaveBeenCalledWith({ id: "pst_a" }, expect.anything());
    });
    it("labels unpublished changes and names an untitled draft", () => {
        show({ status: "published", hasUnpublishedChanges: true, title: "" });
        expect(screen.getByText("Unpublished changes")).toBeTruthy();
        expect(screen.getByRole("link", { name: "Untitled" })).toBeTruthy();
    });
});

// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

/** The history Sheet: reasons and the live badge, the compare rows, restore with expectedVersion. */
const showAlert = vi.fn();
const actions = vi.hoisted(() => ({
    listRevisionsAction: vi.fn(),
    getRevisionAction: vi.fn(),
    restoreRevisionAction: vi.fn(),
}));

vi.mock("next/dynamic", () => ({ default: () => ({ body }) => <div data-testid="preview">{body}</div> }));
vi.mock("@/contexts/appContext", () => ({ useApp: () => ({ showAlert }) }));
vi.mock("@/actions/blog.actions", () => actions);

const { default: RevisionHistory } = await import("@/components/blog/revisionHistory");

const items = [
    { id: 3, reason: "commit", draftVersion: 5, createdAt: "2026-11-20T09:00:00.000Z", title: "T", words: 4, live: true },
    { id: 2, reason: "manual", draftVersion: 4, createdAt: "2026-11-20T08:00:00.000Z", title: "T", words: 3, live: false },
    { id: 1, reason: "restore", draftVersion: 3, createdAt: "2026-11-20T07:00:00.000Z", title: "T", words: 2, live: false },
    { id: 0, reason: "periodic", draftVersion: 2, createdAt: "2026-11-20T06:00:00.000Z", title: "T", words: 1, live: false },
];
const old = { id: 2, reason: "manual", title: "T", body: "one\nold\nthree", tags: ["frontend"], coverUrl: null, createdAt: items[1].createdAt };

function setup(props = {}) {
    actions.listRevisionsAction.mockResolvedValue({ success: true, data: items });
    actions.getRevisionAction.mockResolvedValue({ success: true, data: old });
    const onRestored = vi.fn();
    render(<RevisionHistory postId="pst_1" open onOpenChange={vi.fn()} currentBody={"one\nnew\nthree"} expectedVersion={7} onRestored={onRestored} {...props} />);
    return { onRestored };
}
const pickManual = async () => {
    fireEvent.click(await screen.findByRole("button", { name: /Saved by hand/ }));
    await screen.findByRole("tab", { name: "Compare" });
};
const openCompare = () => {
    const tab = screen.getByRole("tab", { name: "Compare" });
    fireEvent.mouseDown(tab, { button: 0 });
    fireEvent.click(tab);
};

afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe("RevisionHistory", () => {
    it("lists reasons and marks the live version", async () => {
        setup();
        const list = await screen.findByRole("list", { name: "Versions" });
        for (const label of ["Published", "Saved by hand", "Before restoring", "Automatic"]) expect(within(list).getByText(label)).toBeTruthy();
        expect(within(list).getAllByText("Showing now")).toHaveLength(1);
        expect(within(within(list).getAllByRole("listitem")[0]).getByText("Showing now")).toBeTruthy();
    });

    it("compares a version with the text in the editor", async () => {
        setup();
        await pickManual();
        openCompare();
        const rows = await screen.findAllByRole("listitem");
        const diff = rows.filter((row) => /added|removed/.test(row.textContent));
        expect(diff.map((row) => row.textContent)).toEqual(["−removednew", "+addedold"]);
        expect(diff[0].className).toContain("bg-destructive-soft");
        expect(diff[1].className).toContain("bg-success-soft");
    });

    it("says so when a version is too long to compare", async () => {
        const big = Array.from({ length: 3001 }, (_, i) => `l${i}`).join("\n");
        setup({ currentBody: big });
        await pickManual();
        openCompare();
        expect(await screen.findByText("Too long to compare line by line.")).toBeTruthy();
    });

    it("restores after confirming, with the version the editor holds", async () => {
        const restored = { version: 8, savedAt: "2026-11-20T10:00:00.000Z", title: "T", body: old.body, tags: ["frontend"], coverUrl: null };
        actions.restoreRevisionAction.mockResolvedValue({ success: true, data: restored });
        const onOpenChange = vi.fn();
        const { onRestored } = setup({ onOpenChange });
        await pickManual();
        fireEvent.click(screen.getByRole("button", { name: "Restore this version" }));
        expect(actions.restoreRevisionAction).not.toHaveBeenCalled();
        fireEvent.click(await screen.findByRole("button", { name: "Restore" }));
        await waitFor(() => expect(onRestored).toHaveBeenCalledWith(restored));
        expect(actions.restoreRevisionAction).toHaveBeenCalledWith({ id: "pst_1", revisionId: 2, expectedVersion: 7 });
        expect(onOpenChange).toHaveBeenCalledWith(false);
    });

    it("hands a stale restore (409 with the server draft) to the conflict flow and closes the sheet", async () => {
        const draft = { version: 9 };
        actions.restoreRevisionAction.mockResolvedValue({ success: false, status: 409, message: "x", details: { draft } });
        const onConflict = vi.fn();
        const onOpenChange = vi.fn();
        const { onRestored } = setup({ onConflict, onOpenChange });
        await pickManual();
        fireEvent.click(screen.getByRole("button", { name: "Restore this version" }));
        fireEvent.click(await screen.findByRole("button", { name: "Restore" }));
        await waitFor(() => expect(onConflict).toHaveBeenCalledWith(draft));
        expect(onOpenChange).toHaveBeenCalledWith(false);
        expect(onRestored).not.toHaveBeenCalled();
    });

    it("does not restore while the editor still has unsaved text", async () => {
        const { onRestored } = setup({ beforeRestore: async () => false });
        await pickManual();
        fireEvent.click(screen.getByRole("button", { name: "Restore this version" }));
        fireEvent.click(await screen.findByRole("button", { name: "Restore" }));
        await waitFor(() => expect(showAlert).toHaveBeenCalledWith(409, expect.stringContaining("not saved yet")));
        expect(actions.restoreRevisionAction).not.toHaveBeenCalled();
        expect(onRestored).not.toHaveBeenCalled();
    });
});

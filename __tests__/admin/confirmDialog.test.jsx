// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { useState } from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

import { ConfirmDialog } from "@/components/admin/confirmDialog";
import { Dialog, DialogContent, DialogTitle } from "@/components/shadcn/dialog";

afterEach(cleanup);

const open = (onConfirm) => render(
    <ConfirmDialog open onOpenChange={() => {}} title="Archive?" description="d" confirmLabel="Archive" reasonLabel="Reason" onConfirm={onConfirm} />,
);

describe("ConfirmDialog", () => {
    it("asks for 10 characters by default, like the server", () => {
        const onConfirm = vi.fn();
        open(onConfirm);
        fireEvent.change(screen.getByLabelText("Reason"), { target: { value: "too short" } });
        fireEvent.click(screen.getByRole("button", { name: "Archive" }));
        expect(onConfirm).not.toHaveBeenCalled();
        expect(screen.getByText(/at least 10 characters/)).toBeTruthy();

        fireEvent.change(screen.getByLabelText("Reason"), { target: { value: "  long enough now  " } });
        fireEvent.click(screen.getByRole("button", { name: "Archive" }));
        expect(onConfirm).toHaveBeenCalledWith("long enough now");
    });

    it("puts the cursor in the reason box, so typing a reason never presses Cancel", async () => {
        open(() => {});
        await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText("Reason")));
    });

    it("puts the cursor in the reason box when opened from inside another dialog", async () => {
        function Editor() {
            const [confirming, setConfirming] = useState(false);
            return (
                <Dialog open>
                    <DialogContent>
                        <DialogTitle>Editor</DialogTitle>
                        <button type="button" onClick={() => setConfirming(true)}>Apply</button>
                        <ConfirmDialog open={confirming} onOpenChange={setConfirming} title="t" description="d" confirmLabel="Go" reasonLabel="Reason" onConfirm={() => {}} />
                    </DialogContent>
                </Dialog>
            );
        }
        render(<Editor />);
        fireEvent.click(screen.getByRole("button", { name: "Apply" }));
        await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText("Reason")));
    });

    it("does not call onCancel when the admin confirms", () => {
        const onCancel = vi.fn();
        render(<ConfirmDialog open onOpenChange={() => {}} title="t" description="d" confirmLabel="Go" onConfirm={() => {}} onCancel={onCancel} />);
        fireEvent.click(screen.getByRole("button", { name: "Go" }));
        expect(onCancel).not.toHaveBeenCalled();
    });

    it("calls onCancel when the admin presses Escape", () => {
        const onCancel = vi.fn();
        render(<ConfirmDialog open onOpenChange={() => {}} title="t" description="d" confirmLabel="Go" onConfirm={() => {}} onCancel={onCancel} />);
        fireEvent.keyDown(document.activeElement, { key: "Escape" });
        expect(onCancel).toHaveBeenCalledTimes(1);
    });

    it("still reports a cancel when onConfirm threw and the dialog stayed open", () => {
        const onCancel = vi.fn();
        const boom = () => { throw new Error("boom"); };
        const swallow = (event) => event.preventDefault();
        window.addEventListener("error", swallow);
        render(<ConfirmDialog open onOpenChange={() => {}} title="t" description="d" confirmLabel="Go" onConfirm={boom} onCancel={onCancel} />);
        try { fireEvent.click(screen.getByRole("button", { name: "Go" })); } catch { /* the throw is the point */ }
        window.removeEventListener("error", swallow);
        fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
        expect(onCancel).toHaveBeenCalledTimes(1);
    });

    it("calls onCancel when the admin cancels", () => {
        const onCancel = vi.fn();
        render(<ConfirmDialog open onOpenChange={() => {}} title="t" description="d" confirmLabel="Go" onConfirm={() => {}} onCancel={onCancel} />);
        fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
        expect(onCancel).toHaveBeenCalledTimes(1);
    });

    it("still reports a cancel after an earlier confirm, when its parent controls `open`", () => {
        const onCancel = vi.fn();
        function Parent() {
            const [open, setOpen] = useState(false);
            return (
                <>
                    <button type="button" onClick={() => setOpen(true)}>Open</button>
                    <ConfirmDialog open={open} onOpenChange={setOpen} title="t" description="d" confirmLabel="Go" onConfirm={() => {}} onCancel={onCancel} />
                </>
            );
        }
        render(<Parent />);
        fireEvent.click(screen.getByRole("button", { name: "Open" }));
        fireEvent.click(screen.getByRole("button", { name: "Go" }));
        fireEvent.click(screen.getByRole("button", { name: "Open" }));
        fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
        expect(onCancel).toHaveBeenCalledTimes(1);
    });
});

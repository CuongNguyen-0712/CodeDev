// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

import { ConfirmDialog } from "@/components/admin/confirmDialog";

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
});

// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

vi.mock("@/contexts/appContext", () => ({ useApp: () => ({ showAlert: vi.fn() }) }));
const mutation = () => ({ mutate: vi.fn(), isPending: false });
vi.mock("@/mutations/premium.mutation", () => ({
    useAdminAdjustPoints: mutation, useAdminAdjustExperience: mutation, useAdminGrant: mutation, useAdminRevoke: mutation,
    newIdempotencyKey: () => "key-12345678",
}));

const { AdjustBalance } = await import("@/components/admin/accessAdmin");

afterEach(cleanup);

describe("AdjustBalance confirmation", () => {
    it("says when EXP stops at 0 instead of going negative", () => {
        render(<AdjustBalance kind="exp" user={{ id: "u1", username: "minh", exp: 100 }} onAdjusted={() => {}} />);
        fireEvent.change(screen.getByLabelText(/Amount/), { target: { value: "-500" } });
        fireEvent.click(screen.getByRole("button", { name: "Apply adjustment" }));
        expect(screen.getByRole("alertdialog").textContent).toMatch(/100 → 0 EXP \(-500\)\. EXP never goes below 0\./);
        expect(screen.getByRole("heading", { name: "Adjust EXP?" })).toBeTruthy();
    });
});

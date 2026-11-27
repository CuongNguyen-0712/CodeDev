// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

const { ScopeChip } = await import("@/components/admin/ui/scopeChip");

afterEach(cleanup);

describe("ScopeChip", () => {
    it("shows the scope and clears it", () => {
        const onClear = vi.fn();
        render(<ScopeChip label="minh" onClear={onClear} />);
        expect(screen.getByText("Scoped to minh")).toBeTruthy();
        fireEvent.click(screen.getByRole("button", { name: "Remove filter: minh" }));
        expect(onClear).toHaveBeenCalledTimes(1);
    });
});

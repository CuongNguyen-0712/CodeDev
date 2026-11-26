// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

import ListSearch from "@/components/admin/ui/listSearch";

afterEach(() => {
    cleanup();
    vi.useRealTimers();
});

describe("ListSearch", () => {
    it("clear empties the box and reports ''", () => {
        vi.useFakeTimers();
        const onChange = vi.fn();
        render(<ListSearch value="" onChange={onChange} label="Search users" delay={300} />);
        const box = screen.getByRole("searchbox");

        fireEvent.change(box, { target: { value: "ab" } });
        act(() => vi.advanceTimersByTime(300));
        expect(onChange).toHaveBeenLastCalledWith("ab");

        fireEvent.click(screen.getByRole("button", { name: "Clear search" }));
        expect(box.value).toBe("");
        act(() => vi.advanceTimersByTime(300));
        expect(onChange).toHaveBeenLastCalledWith("");
    });
});

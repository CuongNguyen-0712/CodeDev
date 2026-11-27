// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

import ListSearch, { trim } from "@/components/admin/ui/listSearch";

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

    it("keeps what is typed while a trim normalize emits the trimmed value", () => {
        vi.useFakeTimers();
        const onChange = vi.fn();
        const { rerender } = render(<ListSearch value="" onChange={onChange} normalize={trim} label="Search" delay={300} />);
        const box = screen.getByRole("searchbox");
        fireEvent.change(box, { target: { value: "john " } });
        act(() => vi.advanceTimersByTime(300));
        expect(onChange).toHaveBeenLastCalledWith("john");
        rerender(<ListSearch value="john" onChange={onChange} normalize={trim} label="Search" delay={300} />);
        expect(box.value).toBe("john ");
        fireEvent.change(box, { target: { value: "john smith" } });
        act(() => vi.advanceTimersByTime(300));
        rerender(<ListSearch value="john smith" onChange={onChange} normalize={trim} label="Search" delay={300} />);
        expect(box.value).toBe("john smith");
    });

    it("shows 'Stripe' while emitting 'stripe'", () => {
        vi.useFakeTimers();
        const onChange = vi.fn();
        const lower = (text) => text.toLowerCase();
        const { rerender } = render(<ListSearch value="" onChange={onChange} normalize={lower} label="Search" delay={300} />);
        const box = screen.getByRole("searchbox");
        fireEvent.change(box, { target: { value: "Stripe" } });
        act(() => vi.advanceTimersByTime(300));
        expect(onChange).toHaveBeenLastCalledWith("stripe");
        rerender(<ListSearch value="stripe" onChange={onChange} normalize={lower} label="Search" delay={300} />);
        expect(box.value).toBe("Stripe");
    });

    it("still resyncs when the value changes from outside", () => {
        const { rerender } = render(<ListSearch value="ann" onChange={() => {}} normalize={trim} label="Search" delay={300} />);
        rerender(<ListSearch value="bob" onChange={() => {}} normalize={trim} label="Search" delay={300} />);
        expect(screen.getByRole("searchbox").value).toBe("bob");
    });
});

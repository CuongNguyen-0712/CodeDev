// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

import SearchInput from "@/components/ui/searchInput";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/shadcn/dialog";

afterEach(cleanup);

const show = (props) => {
    const onClear = vi.fn();
    const parent = vi.fn();
    render(
        <div onKeyDown={parent}>
            <SearchInput label="Search" value="" onChange={() => {}} onClear={onClear} {...props} />
        </div>,
    );
    return { onClear, parent, box: screen.getByRole("searchbox") };
};
const clearButton = () => screen.queryByRole("button", { name: "Clear search" });

describe("SearchInput", () => {
    it("shows no clear button when empty", () => {
        show();
        expect(clearButton()).toBeNull();
    });

    it("clear button calls onClear and refocuses the box", () => {
        const { onClear, box } = show({ value: "abc" });
        fireEvent.click(clearButton());
        expect(onClear).toHaveBeenCalledTimes(1);
        expect(document.activeElement).toBe(box);
    });

    it("clear button is round and the box has no duplicate name without label", () => {
        show({ value: "abc", label: undefined, placeholder: "Find" });
        expect(clearButton().className).toContain("rounded-full");
        expect(screen.getByRole("searchbox").hasAttribute("aria-label")).toBe(false);
    });

    it("Esc with text clears and does not bubble", () => {
        const { onClear, parent, box } = show({ value: "abc" });
        fireEvent.keyDown(box, { key: "Escape" });
        expect(onClear).toHaveBeenCalledTimes(1);
        expect(parent).not.toHaveBeenCalled();
    });

    it("Esc on empty box bubbles and does not clear", () => {
        const { onClear, parent, box } = show();
        fireEvent.keyDown(box, { key: "Escape" });
        expect(onClear).not.toHaveBeenCalled();
        expect(parent).toHaveBeenCalled();
    });

    it("Esc with text inside a Radix dialog clears without closing it", () => {
        const onClear = vi.fn();
        const onOpenChange = vi.fn();
        render(
            <Dialog open onOpenChange={onOpenChange}>
                <DialogContent>
                    <DialogTitle>Pick</DialogTitle>
                    <DialogDescription>Search</DialogDescription>
                    <SearchInput label="Search" value="abc" onChange={() => {}} onClear={onClear} />
                </DialogContent>
            </Dialog>,
        );
        fireEvent.keyDown(screen.getByRole("searchbox"), { key: "Escape" });
        expect(onClear).toHaveBeenCalledTimes(1);
        expect(onOpenChange).not.toHaveBeenCalled();
    });

    it("Esc on an empty box inside a Radix dialog still closes it", () => {
        const onOpenChange = vi.fn();
        render(
            <Dialog open onOpenChange={onOpenChange}>
                <DialogContent>
                    <DialogTitle>Pick</DialogTitle>
                    <DialogDescription>Search</DialogDescription>
                    <SearchInput label="Search" value="" onChange={() => {}} onClear={vi.fn()} />
                </DialogContent>
            </Dialog>,
        );
        fireEvent.keyDown(screen.getByRole("searchbox"), { key: "Escape" });
        expect(onOpenChange).toHaveBeenCalledWith(false);
    });

    it("readOnly hides clear", () => {
        show({ value: "abc", readOnly: true });
        expect(clearButton()).toBeNull();
    });

    it("no onClear means no clear button", () => {
        show({ value: "abc", onClear: undefined });
        expect(clearButton()).toBeNull();
    });

    it("renders children after clear", () => {
        show({ value: "abc", children: <button type="button">Filters</button> });
        expect(screen.getByRole("button", { name: "Filters" })).toBeTruthy();
        expect(clearButton()).toBeTruthy();
    });
});

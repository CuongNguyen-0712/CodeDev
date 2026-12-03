// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";

import LoadMore, { useClientPage } from "@/components/admin/ui/loadMore";

afterEach(cleanup);

const rows = (count) => Array.from({ length: count }, (_, index) => ({ id: index }));

describe("LoadMore", () => {
    it("shows a total when given", () => {
        const onMore = vi.fn();
        render(<LoadMore shown={50} total={120} hasMore onMore={onMore} />);
        expect(screen.getByText("50 of 120")).toBeTruthy();
        fireEvent.click(screen.getByRole("button", { name: "Load more" }));
        expect(onMore).toHaveBeenCalledTimes(1);
    });

    it("falls back to shown", () => {
        render(<LoadMore shown={50} hasMore onMore={() => { }} />);
        expect(screen.getByText("50 shown")).toBeTruthy();
    });

    it("hides the button at the end", () => {
        render(<LoadMore shown={12} total={12} hasMore={false} onMore={() => { }} />);
        expect(screen.queryByRole("button")).toBeNull();
    });

    it("disables the button while loading", () => {
        render(<LoadMore shown={50} hasMore loading onMore={() => { }} />);
        expect(screen.getByRole("button").disabled).toBe(true);
        expect(screen.getByRole("button").textContent).toBe("Loading…");
    });
});

describe("useClientPage", () => {
    it("keeps the page when the same filter refetches", () => {
        const { result, rerender } = renderHook(({ list, key }) => useClientPage(list, 50, key), { initialProps: { list: rows(120), key: "a" } });
        act(() => result.current.more());
        rerender({ list: rows(120), key: "a" });
        expect(result.current.visible).toHaveLength(100);
    });

    it("pages client rows and starts over when the filter changes", () => {
        const { result, rerender } = renderHook(({ list, key }) => useClientPage(list, 50, key), { initialProps: { list: rows(120), key: "a" } });
        expect(result.current.visible).toHaveLength(50);
        expect(result.current.hasMore).toBe(true);
        act(() => result.current.more());
        expect(result.current.visible).toHaveLength(100);
        expect(result.current.total).toBe(120);
        rerender({ list: rows(30), key: "b" });
        expect(result.current.visible).toHaveLength(30);
        expect(result.current.hasMore).toBe(false);
    });
});

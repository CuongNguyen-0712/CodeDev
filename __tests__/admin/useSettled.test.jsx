// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import useSettled from "@/components/admin/ui/useSettled";

afterEach(() => vi.useRealTimers());

const setup = (k) => renderHook(({ k }) => useSettled(k, 500), { initialProps: { k } });

describe("useSettled", () => {
    it("is false on mount and true after the delay", () => {
        vi.useFakeTimers();
        const { result } = setup("/admin/users|a");
        expect(result.current).toBe(false);
        act(() => vi.advanceTimersByTime(500));
        expect(result.current).toBe(true);
    });

    it("resets when the key changes", () => {
        vi.useFakeTimers();
        const { result, rerender } = setup("/admin/users|a");
        act(() => vi.advanceTimersByTime(500));
        expect(result.current).toBe(true);
        rerender({ k: "/admin/runs|a" });
        expect(result.current).toBe(false);
        act(() => vi.advanceTimersByTime(500));
        expect(result.current).toBe(true);
    });

    it("stays settled when the key is unchanged", () => {
        vi.useFakeTimers();
        const { result, rerender } = setup("/admin/users|a");
        act(() => vi.advanceTimersByTime(500));
        rerender({ k: "/admin/users|a" });
        expect(result.current).toBe(true);
    });
});

// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useCountUp } from "@/hooks/useCountUp";

const setReducedMotion = (reduce) => {
    window.matchMedia = (query) => ({
        matches: reduce && query === "(prefers-reduced-motion: reduce)",
        addEventListener() { },
        removeEventListener() { },
    });
};
const advance = (ms) => act(() => { vi.advanceTimersByTime(ms); });
const mount = (v) => renderHook(({ value }) => useCountUp(value), { initialProps: { value: v } });

beforeEach(() => {
    vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame", "performance"] });
    setReducedMotion(false);
});
afterEach(() => vi.useRealTimers());

describe("useCountUp", () => {
    it("shows the value on first render", () => {
        expect(mount(120).result.current).toBe(120);
    });

    it("shows the first real value at once", () => {
        const { result, rerender } = mount(null);
        expect(result.current).toBeNull();
        rerender({ value: 500 });
        expect(result.current).toBe(500);
    });

    it("counts up in integers and lands on the target", () => {
        const { result, rerender } = mount(100);
        rerender({ value: 200 });
        advance(300);
        expect(result.current).toBeGreaterThan(100);
        expect(result.current).toBeLessThan(200);
        expect(Number.isInteger(result.current)).toBe(true);
        advance(400);
        expect(result.current).toBe(200);
    });

    it("counts down", () => {
        const { result, rerender } = mount(200);
        rerender({ value: 150 });
        advance(300);
        expect(result.current).toBeLessThan(200);
        expect(result.current).toBeGreaterThan(150);
        advance(400);
        expect(result.current).toBe(150);
    });

    it("restarts from the number on screen when the target changes", () => {
        const { result, rerender } = mount(0);
        rerender({ value: 100 });
        advance(300);
        const shown = result.current;
        rerender({ value: 1000 });
        advance(16);
        expect(result.current).toBeGreaterThanOrEqual(shown);
        expect(result.current).toBeLessThan(1000);
        advance(700);
        expect(result.current).toBe(1000);
    });

    it("a late frame lands on the target", () => {
        const { result, rerender } = mount(0);
        rerender({ value: 100 });
        advance(5000);
        expect(result.current).toBe(100);
    });

    it("jumps when reduced motion is on, read at the time of the change", () => {
        const { result, rerender } = mount(0);
        setReducedMotion(true);
        rerender({ value: 100 });
        expect(result.current).toBe(100);
    });

    it("stops on unmount", () => {
        const cancel = vi.spyOn(window, "cancelAnimationFrame");
        const { rerender, unmount } = mount(0);
        rerender({ value: 100 });
        advance(100);
        unmount();
        expect(cancel).toHaveBeenCalled();
        expect(() => advance(1000)).not.toThrow();
    });
});

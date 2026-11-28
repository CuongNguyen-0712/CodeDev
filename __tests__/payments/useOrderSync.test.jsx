// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const mutate = vi.fn();
vi.mock("@/mutations/premium.mutation", () => ({ useSyncOrder: () => ({ isPending: false, mutate: (id) => mutate(id) }) }));

describe("useOrderSync minIntervalMs", () => {
    beforeEach(() => {
        vi.useFakeTimers();
        mutate.mockReset();
    });
    afterEach(() => vi.useRealTimers());

    // One order poll every 3 s for a minute; returns how many syncs ran.
    async function run(options) {
        const { useOrderSync } = await import("@/components/commerce/useOrderSync");
        const client = new QueryClient();
        const wrapper = ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
        const view = renderHook(({ updated }) => useOrderSync("o1", true, updated, options), { wrapper, initialProps: { updated: 1 } });
        for (let i = 2; i < 22; i++) {
            vi.advanceTimersByTime(3000);
            view.rerender({ updated: i });
        }
        return mutate.mock.calls.length;
    }

    it("default: one sync per poll, up to the cap of 6", async () => {
        expect(await run(undefined)).toBe(6);
    });

    it("minIntervalMs 20000 spaces the syncs: 3 in a minute of 3 s polls", async () => {
        expect(await run({ minIntervalMs: 20000 })).toBe(3);
    });
});

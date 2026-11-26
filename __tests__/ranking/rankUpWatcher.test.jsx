// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

vi.mock("next-auth/react", () => ({
    useSession: () => ({ status: "authenticated", data: { user: { id: "u1" } } }),
}));
vi.mock("@/clients/user.client", () => ({ userClient: { getMyRanks: vi.fn() } }));
vi.mock("@/components/ui/alert", () => ({ notify: vi.fn() }));

import { userClient } from "@/clients/user.client";
import { notify } from "@/components/ui/alert";
import { RankUpWatcher } from "@/components/ui/level";
import { useRewardsStore } from "@/stores/rewardsStore";
import { userKeys } from "@/keys/user.keys";
import { readRankBaseline, writeRankBaseline } from "@/lib/rankBaseline";

const getMyRanks = userClient.getMyRanks;
const ranks = (t) => ({
    overall: { tier: t, title: "T" + t },
    exp: { tier: 1, title: "E1" },
    points: { tier: 1, title: "P1" },
});

let queryClient;
const Wrapper = ({ children }) => <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
const mount = () => render(<Wrapper><RankUpWatcher /></Wrapper>);
const bump = () => act(() => useRewardsStore.getState().bumpRewards());

beforeEach(() => {
    queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    useRewardsStore.setState(useRewardsStore.getInitialState());
    localStorage.clear();
    vi.clearAllMocks();
});
afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
});

describe("RankUpWatcher", () => {
    it("does not fetch ranks on mount", async () => {
        mount();
        await new Promise((r) => setTimeout(r, 20));
        expect(getMyRanks).not.toHaveBeenCalled();
    });

    it("after a reward, toasts a tier that rose above the stored baseline", async () => {
        writeRankBaseline("u1", ranks(1));
        getMyRanks.mockResolvedValue(ranks(2));
        mount();
        bump();
        await waitFor(() => expect(notify).toHaveBeenCalledWith(200, "New rank: T2 on the Overall board", { id: "rank-up-overall-T2", kind: "rank" }));
        expect(readRankBaseline("u1").overall.tier).toBe(2);
    });

    it("ignores a baseline stored for another account and replaces it", async () => {
        writeRankBaseline("someone-else", ranks(1));
        getMyRanks.mockResolvedValue(ranks(2));
        mount();
        bump();
        await waitFor(() => expect(readRankBaseline("u1")?.overall.tier).toBe(2));
        expect(notify).not.toHaveBeenCalled();
    });

    it("survives a throwing localStorage", async () => {
        vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("denied"); });
        vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("denied"); });
        getMyRanks.mockResolvedValue(ranks(2));
        mount();
        bump();
        await waitFor(() => expect(getMyRanks).toHaveBeenCalledTimes(1));
        await new Promise((r) => setTimeout(r, 20));
        expect(notify).not.toHaveBeenCalled();
    });

    it("ranks loaded by another component set the baseline without a request", async () => {
        mount();
        act(() => queryClient.setQueryData(userKeys.ranks(), ranks(1)));
        await waitFor(() => expect(readRankBaseline("u1")?.overall.tier).toBe(1));
        expect(getMyRanks).not.toHaveBeenCalled();
    });

    it("fetches once on the first reward", async () => {
        getMyRanks.mockResolvedValue(ranks(1));
        mount();
        bump();
        await waitFor(() => expect(readRankBaseline("u1")?.overall.tier).toBe(1));
        expect(getMyRanks).toHaveBeenCalledTimes(1);
    });

    it("sends one request on the first reward when the cached ranks are stale", async () => {
        queryClient.setQueryData(userKeys.ranks(), ranks(1), { updatedAt: Date.now() - 10 * 60 * 1000 });
        getMyRanks.mockResolvedValue(ranks(1));
        mount();
        bump();
        await waitFor(() => expect(getMyRanks).toHaveBeenCalled());
        await new Promise((r) => setTimeout(r, 20));
        expect(getMyRanks).toHaveBeenCalledTimes(1);
    });
});

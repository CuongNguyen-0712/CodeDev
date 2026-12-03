// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { TooltipProvider } from "@/components/shadcn/tooltip";

const RUN_ID = "0b1f6c1e-aaaa-4bbb-8ccc-123456789abc";
const run = {
    id: RUN_ID, user_id: "u1", username: "minh", challenge_title: "Reverse a list", course_title: "Rust 101", language: "rust", run_type: "run",
    status: "completed", tests: [{ id: 1, name: "t1", status: "passed" }], has_source: false, sandbox: null,
    queued_at: null, started_at: null, finished_at: null, published_at: null, deadline_at: null,
};
const adminClient = { getRun: vi.fn(), getRunSource: vi.fn() };

// A tiny URL store so tab changes written by useUrlFilters come back through useSearchParams.
const url = { search: "", listeners: new Set() };
vi.mock("next/navigation", async () => {
    const { useSyncExternalStore } = await import("react");
    return {
        usePathname: () => "/admin/runs/r1",
        useRouter: () => ({ replace: (href) => { url.search = href.split("?")[1] || ""; url.listeners.forEach((fn) => fn()); } }),
        useSearchParams: () => new URLSearchParams(useSyncExternalStore((fn) => { url.listeners.add(fn); return () => url.listeners.delete(fn); }, () => url.search)),
    };
});
vi.mock("@/clients/premium.client", () => ({ adminClient }));
vi.mock("@/contexts/appContext", () => ({ useApp: () => ({ showAlert: vi.fn() }) }));
vi.mock("@/components/admin/adminContext", () => ({ useAdmin: () => ({ can: () => false }) }));
vi.mock("@/mutations/premium.mutation", () => ({ useAdminCancelRun: () => ({ mutate: vi.fn(), isPending: false }) }));

const { default: RunDetail } = await import("@/components/admin/runs/runDetail");

const mount = () => render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <TooltipProvider><RunDetail runId="r1" /></TooltipProvider>
    </QueryClientProvider>
);

beforeEach(() => { url.search = ""; adminClient.getRun.mockResolvedValue(run); });
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe("RunDetail", () => {
    it("names the run by its challenge and learner, with the full id in the facts", async () => {
        mount();
        // The loading header has its own h1 ("Loading run"), so wait for the loaded one by name.
        expect((await screen.findByRole("heading", { level: 1, name: "Run · Reverse a list" })).textContent).toBe("Run · Reverse a list");
        expect(screen.getAllByText("minh").length).toBeGreaterThan(0);
        expect(screen.getByText(RUN_ID)).toBeTruthy();
        expect(screen.getByRole("button", { name: "Copy run id" })).toBeTruthy();
    });

    it("copies the full id", async () => {
        const writeText = vi.fn().mockResolvedValue();
        Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
        mount();
        fireEvent.click(await screen.findByRole("button", { name: "Copy run id" }));
        expect(writeText).toHaveBeenCalledWith(RUN_ID);
    });

    it("keeps the tab in the URL, and falls back to Tests for an unknown one", async () => {
        url.search = "tab=bogus";
        mount();
        expect((await screen.findByRole("button", { name: "Tests" })).getAttribute("aria-current")).toBe("page");
        fireEvent.click(screen.getByRole("button", { name: "Timeline" }));
        expect(url.search).toBe("tab=timeline");
        expect(screen.getByRole("button", { name: "Timeline" }).getAttribute("aria-current")).toBe("page");
    });

    it("titles the error page with the route id", async () => {
        adminClient.getRun.mockRejectedValue(Object.assign(new Error("boom"), { status: 404 }));
        mount();
        expect((await screen.findByRole("heading", { level: 1, name: "r1" })).textContent).toBe("r1");
        expect(screen.getByRole("button", { name: "Retry" })).toBeTruthy();
    });
});

// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";

const dashboard = {
    counts: {
        dead_letters_open: 0, runs_expired: 0, purge_soon: 0, courses: { draft: 2 }, courses_low_rated: 0, feedback_open: 0,
        staff: {}, runs_today: 0, runs_failed_today: 0,
    },
    topCourses: [], audit: [], health: { status: "healthy" }, deployment: { environment: "test" },
};

vi.mock("@/clients/premium.client", () => ({ adminClient: {} }));
vi.mock("@/queries/premium.query", () => ({
    adminQueries: {
        dashboard: () => ({ queryKey: ["dashboard"], queryFn: async () => dashboard }),
        activity: () => ({ queryKey: ["activity"], queryFn: async () => ({ current: [], previous: [] }) }),
    },
}));
vi.mock("next/navigation", () => ({
    useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
    usePathname: () => "/admin",
    useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/components/admin/adminContext", () => ({ useAdmin: () => ({ can: () => true }) }));
vi.mock("@/stores/adminTimeZoneStore", () => ({
    useAdminTimeZoneStore: (selector) => selector({ zone: "UTC", ready: true }),
}));

const { default: AdminOverview } = await import("@/components/admin/overview/adminOverview");

afterEach(() => cleanup());

describe("Overview needs-attention links", () => {
    it("sends the draft-courses Review link to the draft filter", async () => {
        render(
            <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
                <AdminOverview />
            </QueryClientProvider>
        );
        const row = (await screen.findByText("Draft courses")).closest("li");
        expect(row.querySelector("a").getAttribute("href")).toBe("/admin/courses?status=draft");
    });

    it("names the target in the Review link", async () => {
        render(
            <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
                <AdminOverview />
            </QueryClientProvider>
        );
        const link = await screen.findByRole("link", { name: "Review Draft courses" });
        expect(link.getAttribute("href")).toBe("/admin/courses?status=draft");
    });

    it("leads with the open-work count", async () => {
        render(
            <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
                <AdminOverview />
            </QueryClientProvider>
        );
        const term = await screen.findByText("Open work");
        // Only draft courses wait in the mock counts (2).
        expect(term.parentElement.querySelector("dd").textContent).toBe("2");
    });
});

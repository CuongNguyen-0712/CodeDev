// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

const perms = new Set();
const adminClient = { listRuns: vi.fn(), listEnrollments: vi.fn(), getOrders: vi.fn(), getUserActivity: vi.fn() };
const user = {
    username: "minh", email: "m@x.io", state: "active", created_at: "2026-01-01T00:00:00Z", providers: [], points: 0, level: 1, exp: 0,
    sessions: [], roles: [], assignableRoles: [], permissions: {},
    enrollments: [{ course_id: "c1", title: "Rust 101", status: "in_progress", progress: 10, last_seen: null }],
};
// A tiny URL store so tab changes written by useUrlFilters come back through useSearchParams.
const url = { search: "", listeners: new Set() };
vi.mock("next/navigation", async () => {
    const { useSyncExternalStore } = await import("react");
    return {
        usePathname: () => "/admin/users/pub-1",
        useRouter: () => ({ replace: (href) => { url.search = href.split("?")[1] || ""; url.listeners.forEach((fn) => fn()); } }),
        useSearchParams: () => new URLSearchParams(useSyncExternalStore((fn) => { url.listeners.add(fn); return () => url.listeners.delete(fn); }, () => url.search)),
    };
});
vi.mock("@/clients/premium.client", () => ({ adminClient }));
vi.mock("@/queries/premium.query", () => ({ adminQueries: { user: () => ({ queryKey: ["u"], queryFn: async () => user }) } }));
vi.mock("@/contexts/appContext", () => ({ useApp: () => ({ showAlert: vi.fn() }) }));
vi.mock("@/components/admin/adminContext", () => ({ useAdmin: () => ({ can: (p) => perms.has(p) }) }));
const mutation = () => ({ mutate: vi.fn(), isPending: false });
vi.mock("@/mutations/premium.mutation", () => ({
    useAdminChangeUserRole: mutation, useAdminRevokeUserSessions: mutation, useAdminSetUserStatus: mutation,
    useAdminPublish: mutation, useAdminRemoveOffer: mutation, useAdminSetOffer: mutation, useAdminUpdateCourse: mutation,
}));

const { default: UserDetail } = await import("@/components/admin/users/userDetail");

const page = { items: [], nextCursor: null };
beforeEach(() => {
    perms.clear();
    url.search = "";
    adminClient.getUserActivity.mockResolvedValue({ items: [], nextBefore: null });
    adminClient.listRuns.mockResolvedValue(page);
    adminClient.listEnrollments.mockResolvedValue(page);
    adminClient.getOrders.mockResolvedValue({ ...page, total: 0 });
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

const sections = () => within(screen.getByRole("navigation", { name: "User sections" }));
const mount = () => render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <UserDetail userId="pub-1" />
    </QueryClientProvider>
);

describe("UserDetail tabs", () => {
    it("hides Runs, Access and Orders without their permission", async () => {
        mount();
        await screen.findByRole("button", { name: "Activity" });
        for (const name of ["Runs", "Access", "Orders"]) expect(sections().queryByRole("button", { name })).toBeNull();
    });

    it.each([
        ["Runs", "submission.read", "listRuns", { tab: "all", user: "pub-1" }],
        ["Access", "user.read", "listEnrollments", { user: "pub-1" }],
        ["Orders", "order.list", "getOrders", { user: "pub-1" }],
    ])("%s tab asks for this user only", async (name, perm, method, expected) => {
        perms.add(perm);
        mount();
        await screen.findByRole("navigation", { name: "User sections" });
        fireEvent.click(sections().getByRole("button", { name }));
        await waitFor(() => expect(adminClient[method]).toHaveBeenCalledWith(expect.objectContaining(expected)));
        expect(screen.getByRole("link", { name: /Open all/ }).getAttribute("href")).toMatch(/user=pub-1/);
    });

    it("keeps the tab in the URL, and ignores a tab the admin may not open", async () => {
        url.search = "tab=orders";
        mount();
        expect((await screen.findByRole("button", { name: "Activity" })).getAttribute("aria-current")).toBe("page");
        fireEvent.click(screen.getByRole("button", { name: "Roles" }));
        expect(url.search).toBe("tab=roles");
        expect(screen.getByRole("button", { name: "Roles" }).getAttribute("aria-current")).toBe("page");
    });

    it("links learning course titles to the course", async () => {
        mount();
        fireEvent.click(await screen.findByRole("button", { name: "Learning" }));
        expect(screen.getByRole("link", { name: "Rust 101" }).getAttribute("href")).toBe("/admin/courses/c1");
    });
});

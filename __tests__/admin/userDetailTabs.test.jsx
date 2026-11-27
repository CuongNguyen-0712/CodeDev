// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

const perms = new Set();
const adminClient = { listRuns: vi.fn(), listEnrollments: vi.fn(), getOrders: vi.fn(), getUserActivity: vi.fn() };
const user = {
    username: "minh", email: "m@x.io", state: "active", created_at: "2026-01-01T00:00:00Z", providers: [], points: 0, level: 1, exp: 0,
    sessions: [], roles: [], assignableRoles: [], permissions: {},
    enrollments: [{ course_id: "c1", title: "Rust 101", status: "in_progress", progress: 10, last_seen: null }],
};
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
    adminClient.getUserActivity.mockResolvedValue({ items: [], nextBefore: null });
    adminClient.listRuns.mockResolvedValue(page);
    adminClient.listEnrollments.mockResolvedValue(page);
    adminClient.getOrders.mockResolvedValue({ ...page, total: 0 });
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

const mount = () => render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <UserDetail userId="pub-1" />
    </QueryClientProvider>
);

describe("UserDetail tabs", () => {
    it("hides Runs, Access and Orders without their permission", async () => {
        mount();
        await screen.findByRole("tab", { name: "activity" });
        for (const name of ["runs", "access", "orders"]) expect(screen.queryByRole("tab", { name })).toBeNull();
    });

    it.each([
        ["runs", "submission.read", "listRuns", { tab: "all", user: "pub-1" }],
        ["access", "user.read", "listEnrollments", { user: "pub-1" }],
        ["orders", "order.list", "getOrders", { user: "pub-1" }],
    ])("%s tab asks for this user only", async (name, perm, method, expected) => {
        perms.add(perm);
        mount();
        fireEvent.click(await screen.findByRole("tab", { name }));
        await waitFor(() => expect(adminClient[method]).toHaveBeenCalledWith(expect.objectContaining(expected)));
        expect(screen.getByRole("link", { name: /Open all/ }).getAttribute("href")).toMatch(/user=pub-1/);
    });

    it("links learning course titles to the course", async () => {
        mount();
        fireEvent.click(await screen.findByRole("tab", { name: "learning" }));
        expect(screen.getByRole("link", { name: "Rust 101" }).getAttribute("href")).toBe("/admin/courses/c1");
    });
});

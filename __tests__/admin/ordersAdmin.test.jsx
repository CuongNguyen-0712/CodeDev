// @vitest-environment jsdom
// Orders list: rows are a list, a row opens the detail sheet, a failed load shows the retry line.
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

let ordersFn;
const order = {
    id: "ord-1", created_at: "2026-11-10T08:00:00Z", username: "ann", user_public_id: "pub-1", course_title: "Rust 101",
    payment_method: "points", points_total: 50, status: "completed", currency: "VND",
};
vi.mock("@/queries/premium.query", () => ({
    adminQueries: {
        orders: () => ({ queryKey: ["orders"], queryFn: () => ordersFn(), initialPageParam: null, getNextPageParam: () => undefined }),
        order: (id) => ({ queryKey: ["order", id], queryFn: async () => ({ order: { ...order, email: "a@x.io" }, items: [], payments: [], events: [] }) }),
    },
}));
vi.mock("next/navigation", () => ({
    useRouter: () => ({ replace: vi.fn() }),
    usePathname: () => "/admin/orders",
    useSearchParams: () => new URLSearchParams(""),
}));
vi.mock("@/contexts/appContext", () => ({ useApp: () => ({ showAlert: vi.fn() }) }));
vi.mock("@/components/admin/adminContext", () => ({ useAdmin: () => ({ can: () => true }) }));
vi.mock("@/mutations/premium.mutation", () => ({ useAdminRefund: () => ({ isPending: false, mutate: vi.fn() }) }));

const { default: OrdersAdmin } = await import("@/components/admin/ordersAdmin");

afterEach(() => { cleanup(); vi.clearAllMocks(); });
const mount = () => render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <OrdersAdmin />
    </QueryClientProvider>
);

describe("OrdersAdmin", () => {
    it("renders rows as a list and opens the sheet on click", async () => {
        ordersFn = async () => ({ items: [order], nextCursor: null, total: 1 });
        mount();
        const button = await screen.findByRole("button", { name: /^Rust 101/ });
        const list = button.closest("ul");
        expect(within(list).getAllByRole("listitem")).toHaveLength(1);
        fireEvent.click(button);
        expect(await screen.findByText("a@x.io")).toBeTruthy();
    });

    it("shows the error line with Retry", async () => {
        ordersFn = vi.fn().mockRejectedValue(new Error("boom"));
        mount();
        expect(await screen.findByText(/Couldn.t load the orders/)).toBeTruthy();
        const calls = ordersFn.mock.calls.length;
        fireEvent.click(screen.getByRole("button", { name: "Retry" }));
        await waitFor(() => expect(ordersFn.mock.calls.length).toBeGreaterThan(calls));
    });
});

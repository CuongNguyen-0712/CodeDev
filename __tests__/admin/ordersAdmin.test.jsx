// @vitest-environment jsdom
// Orders list: rows are a list, a row opens the detail sheet, a failed load shows the retry line.
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TooltipProvider } from "@/components/shadcn/tooltip";

let ordersFn;
let quoteFn;
let canPerm = () => true;
const refundMutate = vi.fn();
const order = {
    id: "ord-1", created_at: "2026-11-10T08:00:00Z", username: "ann", user_public_id: "pub-1", course_title: "Rust 101",
    payment_method: "points", points_total: 50, status: "completed", currency: "VND",
};
vi.mock("@/components/admin/ui/pageFindings", () => ({ OrdersFinding: () => null }));
vi.mock("@/queries/premium.query", () => ({
    adminQueries: {
        orders: () => ({ queryKey: ["orders"], queryFn: ({ pageParam }) => ordersFn(pageParam), initialPageParam: null, getNextPageParam: (page) => page.nextCursor }),
        refundQuote: (id) => ({ queryKey: ["refundQuote", id], queryFn: () => quoteFn(id), enabled: Boolean(id), retry: false }),
        order: (id) => ({ queryKey: ["order", id], queryFn: async () => ({ order: { ...order, email: "a@x.io" }, items: [], payments: [], events: [] }) }),
    },
}));
vi.mock("next/navigation", () => ({
    useRouter: () => ({ replace: vi.fn() }),
    usePathname: () => "/admin/orders",
    useSearchParams: () => new URLSearchParams(""),
}));
vi.mock("@/contexts/appContext", () => ({ useApp: () => ({ showAlert: vi.fn() }) }));
vi.mock("@/components/admin/adminContext", () => ({ useAdmin: () => ({ can: (p) => canPerm(p) }) }));
vi.mock("@/mutations/premium.mutation", () => ({ useAdminRefund: () => ({ isPending: false, mutate: refundMutate }) }));

const { default: OrdersAdmin } = await import("@/components/admin/ordersAdmin");

afterEach(() => { canPerm = () => true; cleanup(); vi.clearAllMocks(); });
const mount = () => render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <TooltipProvider><OrdersAdmin /></TooltipProvider>
    </QueryClientProvider>
);

describe("OrdersAdmin", () => {
    it("renders rows in a table with a header and opens the sheet on click", async () => {
        ordersFn = async () => ({ items: [order], nextCursor: null, total: 1 });
        mount();
        const button = await screen.findByRole("button", { name: /^Open order Rust 101/ });
        const table = button.closest("table");
        expect(within(table).getAllByRole("columnheader").map((cell) => cell.textContent)).toEqual(expect.arrayContaining(["Course", "Status", "Total"]));
        expect(within(table).getAllByRole("row")).toHaveLength(2);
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

    it("offers Refund only on a completed points order, and sends the reason", async () => {
        ordersFn = async () => ({ items: [order, { ...order, id: "ord-2", status: "failed" }], nextCursor: null, total: 2 });
        mount();
        await screen.findAllByRole("button", { name: /^Open order Rust 101/ });
        expect(screen.getAllByRole("button", { name: /^Refund/ })).toHaveLength(1);
        fireEvent.click(screen.getByRole("button", { name: /^Refund/ }));
        fireEvent.change(await screen.findByRole("textbox"), { target: { value: "Duplicate purchase by mistake" } });
        fireEvent.click(screen.getByRole("button", { name: "Refund and revoke" }));
        await waitFor(() => expect(refundMutate).toHaveBeenCalled());
        expect(refundMutate.mock.calls[0][0]).toEqual({ orderId: "ord-1", reason: "Duplicate purchase by mistake" });
    });

    it("payOS order: shows the amount payOS received, and confirm waits for it", async () => {
        const payos = { ...order, id: "ord-3", payment_method: "gateway", provider: "payos", amount_minor: 249000 };
        ordersFn = async () => ({ items: [payos], nextCursor: null, total: 1 });
        let release;
        quoteFn = vi.fn(() => new Promise((resolve) => { release = resolve; }));
        mount();
        fireEvent.click(await screen.findByRole("button", { name: /^Refund/ }));
        expect(await screen.findByText(/Checking the amount/)).toBeTruthy();
        expect(screen.getByRole("button", { name: "Refund and revoke" }).disabled).toBe(true);
        release({ provider: "payos", method: "manual", amountReceived: 200000, currency: "VND" });
        expect(await screen.findByText(/payOS received .*200,000.* Transfer exactly this amount back to ann first/)).toBeTruthy();
        expect(screen.getByRole("button", { name: "Refund and revoke" }).disabled).toBe(false);
        expect(quoteFn).toHaveBeenCalledWith("ord-3");
    });

    it("payOS order: a failed quote shows an error and keeps confirm disabled", async () => {
        ordersFn = async () => ({ items: [{ ...order, id: "ord-3", payment_method: "gateway", provider: "payos", amount_minor: 249000 }], nextCursor: null, total: 1 });
        quoteFn = vi.fn().mockRejectedValue(new Error("502"));
        mount();
        fireEvent.click(await screen.findByRole("button", { name: /^Refund/ }));
        expect(await screen.findByText(/Could not read the amount/)).toBeTruthy();
        expect(screen.getByRole("button", { name: "Refund and revoke" }).disabled).toBe(true);
    });

    it("hides Refund without order.refund", async () => {
        canPerm = () => false;
        ordersFn = async () => ({ items: [order], nextCursor: null, total: 1 });
        mount();
        await screen.findByRole("button", { name: /^Open order Rust 101/ });
        expect(screen.queryByRole("button", { name: /^Refund/ })).toBeNull();
    });

    it("Load more requests the next page", async () => {
        ordersFn = vi.fn(async (cursor) => (cursor ? { items: [{ ...order, id: "ord-9" }], nextCursor: null, total: 2 } : { items: [order], nextCursor: "c1", total: 2 }));
        mount();
        fireEvent.click(await screen.findByRole("button", { name: "Load more" }));
        await waitFor(() => expect(ordersFn).toHaveBeenCalledWith("c1"));
    });
});

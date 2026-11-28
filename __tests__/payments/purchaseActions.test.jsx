// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

vi.mock("next/navigation", () => ({
    useSearchParams: () => new URLSearchParams(),
    useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
    usePathname: () => "/course/c1",
}));
vi.mock("next-auth/react", () => ({ useSession: () => ({ status: "authenticated", data: {} }) }));
vi.mock("@/contexts/appContext", () => ({ useApp: () => ({ showAlert: vi.fn() }) }));
vi.mock("@/mutations/course.mutation", () => ({ useCourseRegister: () => ({ isPending: false, mutateAsync: vi.fn() }) }));

const checkout = vi.fn();
const syncOrder = vi.fn();
vi.mock("@/clients/premium.client", async (importOriginal) => ({
    ...(await importOriginal()),
    commerceClient: { checkout: (a) => checkout(a), syncOrder: (id) => syncOrder(id), getOrder: vi.fn() },
}));

const course = (methods) => ({
    id: "c1", title: "Node", access_model: "premium", owned: false, publish_status: "published",
    offers: { money: { amountMinor: 249000, currency: "VND", ...(methods && { methods }) } },
});

async function renderActions(methods) {
    const { PurchaseActions } = await import("@/components/commerce/purchaseActions");
    const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    return render(
        <QueryClientProvider client={client}>
            <PurchaseActions courseId="c1" course={course(methods)} />
        </QueryClientProvider>
    );
}

beforeEach(() => {
    checkout.mockReset();
    syncOrder.mockReset();
});
afterEach(cleanup);

describe("PurchaseActions checkout link", () => {
    it("shows one Pay link to the checkout page when a money method exists", async () => {
        await renderActions(["vietqr", "card"]);
        const link = screen.getByRole("link", { name: "Pay" });
        expect(link.getAttribute("href")).toMatch(/\/checkout\/c1$/);
        expect(screen.queryByRole("button", { name: /Pay by|Buy for/ })).toBeNull();
        expect(checkout).not.toHaveBeenCalled();
    });

    it("no methods: no Pay link", async () => {
        await renderActions([]);
        expect(screen.queryByRole("link", { name: "Pay" })).toBeNull();
    });
});

describe("OrderStatusPage sync", () => {
    const base = { id: "o1", method: "gateway", amountMinor: 1, currency: "VND", course: { id: "c1", title: "Node" } };

    async function renderOrder(order) {
        const { commerceClient } = await import("@/clients/premium.client");
        commerceClient.getOrder.mockReset();
        commerceClient.getOrder.mockImplementation(async () => ({ ...order }));
        // Fake timers freeze Date.now(); move it so the sync's own cache write gets a new dataUpdatedAt.
        syncOrder.mockImplementation(async () => { vi.setSystemTime(Date.now() + 5); return { ...order }; });
        const { default: OrderStatusPage } = await import("@/components/commerce/orderStatusPage");
        const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
        render(<QueryClientProvider client={client}><OrderStatusPage orderId="o1" /></QueryClientProvider>);
        return commerceClient;
    }
    const tick = (ms) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

    beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: false }));
    afterEach(() => vi.useRealTimers());

    it("pending: one call after load, then one per poll, capped at 6; its own write does not re-trigger", async () => {
        await renderOrder({ ...base, status: "pending" });
        await tick(100);
        expect(syncOrder).toHaveBeenCalledTimes(1);
        await tick(1000); // no poll yet: the sync response alone adds nothing
        expect(syncOrder).toHaveBeenCalledTimes(1);
        await tick(3000);
        expect(syncOrder).toHaveBeenCalledTimes(2);
        await tick(3000);
        expect(syncOrder).toHaveBeenCalledTimes(3);
        await tick(30000);
        expect(syncOrder).toHaveBeenCalledTimes(6);
    });

    it("expired: exactly one call", async () => {
        await renderOrder({ ...base, status: "expired" });
        await tick(100);
        await tick(10000);
        expect(syncOrder).toHaveBeenCalledTimes(1);
    });
});

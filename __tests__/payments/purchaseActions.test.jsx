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

const state = { mobile: false };
const notify = vi.fn();
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => state.mobile }));
vi.mock("@/components/ui/alert", () => ({ notify: (...a) => notify(...a) }));

const checkout = vi.fn();
const getEntitlements = vi.fn();
const syncOrder = vi.fn();
vi.mock("@/clients/premium.client", async (importOriginal) => ({
    ...(await importOriginal()),
    commerceClient: { getEntitlements: () => getEntitlements(), checkout: (a) => checkout(a), syncOrder: (id) => syncOrder(id), getOrder: vi.fn() },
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
    getEntitlements.mockReset();
    notify.mockReset();
    state.mobile = false;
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

describe("PurchaseActions failed retry on mobile", () => {
    const wrap = (ui) => (
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>
    );

    it("load failed: the same failure after a retry shows a new toast", async () => {
        state.mobile = true;
        const { PurchaseActions } = await import("@/components/commerce/purchaseActions");
        const onRetry = vi.fn();
        const ui = (error) => wrap(<PurchaseActions courseId="c1" error={error} onRetry={onRetry} />);
        const { rerender } = render(ui(new Error("down")));
        expect(notify).toHaveBeenCalledTimes(1);
        notify.mock.calls[0][2].callback();
        expect(onRetry).toHaveBeenCalledTimes(1);
        rerender(ui(new Error("down")));
        expect(notify).toHaveBeenCalledTimes(2);
    });

    it("access failed: the same failure after a retry shows a new toast", async () => {
        state.mobile = true;
        getEntitlements.mockRejectedValue(Object.assign(new Error("down"), { status: 403 }));
        const { PurchaseActions } = await import("@/components/commerce/purchaseActions");
        const unknownOwner = { ...course(["vietqr"]), owned: undefined };
        render(wrap(<PurchaseActions courseId="c1" course={unknownOwner} />));
        await waitFor(() => expect(notify).toHaveBeenCalledTimes(1));
        await act(async () => { notify.mock.calls[0][2].callback(); });
        await waitFor(() => expect(notify).toHaveBeenCalledTimes(2));
        expect(getEntitlements).toHaveBeenCalledTimes(2);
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

describe("OrderStatusPage continue to payment", () => {
    const base = { id: "o1", method: "gateway", status: "pending", amountMinor: 1, currency: "VND", course: { id: "c1", title: "Node" } };

    async function renderOrder(order) {
        const { commerceClient } = await import("@/clients/premium.client");
        commerceClient.getOrder.mockReset();
        commerceClient.getOrder.mockResolvedValue({ ...order });
        syncOrder.mockResolvedValue(null);
        const { default: OrderStatusPage } = await import("@/components/commerce/orderStatusPage");
        render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><OrderStatusPage orderId="o1" /></QueryClientProvider>);
    }

    it("a pending card order with no provider link continues on the checkout page", async () => {
        await renderOrder({ ...base, checkoutUrl: null });
        const link = await screen.findByRole("link", { name: "Continue to payment" });
        expect(link.getAttribute("href")).toMatch(/\/checkout\/c1$/);
    });

    it("a pending Stripe order resumes on the card method, not the first method", async () => {
        await renderOrder({ ...base, checkoutUrl: null, payment: { id: "p1", status: "pending", provider: "stripe" } });
        const link = await screen.findByRole("link", { name: "Continue to payment" });
        expect(link.getAttribute("href")).toMatch(/\/checkout\/c1\?method=card$/);
    });

    it("a pending order with a provider link keeps the provider button, not the checkout link", async () => {
        await renderOrder({ ...base, checkoutUrl: "https://pay.payos.vn/web/x" });
        await screen.findByRole("button", { name: /Continue to payment/ });
        expect(screen.queryByRole("link", { name: "Continue to payment" })).toBeNull();
    });
});

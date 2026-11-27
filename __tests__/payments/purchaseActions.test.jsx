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

let keyCount = 0;
vi.mock("@/mutations/premium.mutation", async (importOriginal) => ({
    ...(await importOriginal()),
    newIdempotencyKey: () => `key-${++keyCount}`,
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
    keyCount = 0;
    checkout.mockReset();
    syncOrder.mockReset();
});
afterEach(cleanup);

describe("PurchaseActions payment methods", () => {
    it("one method: one buy button that sends that method", async () => {
        checkout.mockReturnValue(new Promise(() => { }));
        await renderActions(["vietqr"]);
        const buttons = screen.getAllByRole("button");
        expect(buttons).toHaveLength(1);
        fireEvent.click(buttons[0]);
        await waitFor(() => expect(checkout).toHaveBeenCalledTimes(1));
        expect(checkout.mock.calls[0][0]).toMatchObject({ courseId: "c1", method: "vietqr", idempotencyKey: "key-1" });
    });

    it("no methods: no money button", async () => {
        await renderActions([]);
        expect(screen.queryAllByRole("button")).toHaveLength(0);
    });

    it("two methods: each button sends its own method and key; both are disabled while one is pending", async () => {
        checkout.mockReturnValue(new Promise(() => { }));
        await renderActions(["vietqr", "card"]);
        const vietqr = screen.getByRole("button", { name: "Pay by VietQR transfer" });
        const card = screen.getByRole("button", { name: "Pay by card" });
        fireEvent.click(vietqr);
        await waitFor(() => expect(checkout).toHaveBeenCalledTimes(1));
        await waitFor(() => expect(screen.getAllByRole("button").every((b) => b.disabled)).toBe(true));
        expect(checkout.mock.calls[0][0]).toMatchObject({ method: "vietqr", idempotencyKey: "key-1" });
        expect(card.disabled).toBe(true);
    });

    it("second method uses a different idempotency key", async () => {
        checkout.mockRejectedValue(Object.assign(new Error("x"), { status: 500 }));
        await renderActions(["vietqr", "card"]);
        fireEvent.click(screen.getByRole("button", { name: "Pay by VietQR transfer" }));
        await waitFor(() => expect(checkout).toHaveBeenCalledTimes(1));
        await waitFor(() => expect(screen.getByRole("button", { name: "Pay by card" }).disabled).toBe(false));
        fireEvent.click(screen.getByRole("button", { name: "Pay by card" }));
        await waitFor(() => expect(checkout).toHaveBeenCalledTimes(2));
        expect(checkout.mock.calls[1][0]).toMatchObject({ method: "card", idempotencyKey: "key-2" });
    });
});

describe("PurchaseActions retry keys", () => {
    it("PROVIDER_UNAVAILABLE drops the method's key so the retry creates a new order", async () => {
        checkout.mockRejectedValue(Object.assign(new Error("down"), { status: 502, code: "PROVIDER_UNAVAILABLE" }));
        await renderActions(["vietqr", "card"]);
        const pay = () => screen.getByRole("button", { name: "Pay by card" });
        fireEvent.click(pay());
        await waitFor(() => expect(checkout).toHaveBeenCalledTimes(1));
        await waitFor(() => expect(pay().disabled).toBe(false));
        fireEvent.click(pay());
        await waitFor(() => expect(checkout).toHaveBeenCalledTimes(2));
        expect(checkout.mock.calls[0][0].idempotencyKey).toBe("key-1");
        expect(checkout.mock.calls[1][0].idempotencyKey).toBe("key-2");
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

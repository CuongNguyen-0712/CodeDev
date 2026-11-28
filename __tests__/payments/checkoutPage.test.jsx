// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const push = vi.fn();
const search = { value: "" };
vi.mock("next/navigation", () => ({
    useSearchParams: () => new URLSearchParams(search.value),
    useRouter: () => ({ push, replace: vi.fn() }),
    usePathname: () => "/checkout/c1",
}));
vi.mock("next-auth/react", () => ({ useSession: () => ({ status: "authenticated", data: {} }) }));
vi.mock("@/contexts/appContext", () => ({ useApp: () => ({ showAlert: vi.fn() }) }));
vi.mock("@/mutations/course.mutation", () => ({ useCourseRegister: () => ({ isPending: false, mutateAsync: vi.fn() }) }));
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => false }));
vi.mock("@/components/ui/alert", () => ({ notify: vi.fn() }));
vi.mock("qrcode", () => ({ default: { toDataURL: vi.fn(async () => "data:image/png;base64,AAAA") } }));

const state = { course: null };
const refetchCourse = vi.fn();
vi.mock("@/hooks/useCourseDetails", () => ({
    useCourseDetails: () => ({ data: state.course, isLoading: false, error: null, refetch: refetchCourse, viewerPending: false }),
}));

const invalidateOwnership = vi.fn();
vi.mock("@/mutations/premium.mutation", async (importOriginal) => ({
    ...(await importOriginal()),
    invalidateOwnership: (...a) => invalidateOwnership(...a),
}));

const checkout = vi.fn();
const getOrder = vi.fn();
const syncOrder = vi.fn();
vi.mock("@/clients/premium.client", async (importOriginal) => ({
    ...(await importOriginal()),
    commerceClient: {
        checkout: (a) => checkout(a),
        getOrder: (id) => getOrder(id),
        syncOrder: (id) => syncOrder(id),
        getEntitlements: vi.fn(),
    },
}));

const course = (methods, extra = {}) => ({
    id: "c1", title: "Node", access_model: "premium", owned: false, publish_status: "published",
    offers: { money: { amountMinor: 249000, currency: "VND", ...(methods && { methods }) } },
    ...extra,
});
const qr = (extra = {}) => ({
    orderId: "o1", kind: "qr", qrCode: "000201", checkoutUrl: "https://pay.payos.vn/web/x",
    description: "CD123", expiresAt: new Date(Date.now() + 30 * 60_000).toISOString(), amountMinor: 249000, currency: "VND", ...extra,
});

async function renderPage() {
    const { default: CheckoutPage } = await import("@/components/commerce/checkout/checkoutPage");
    const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    return render(<QueryClientProvider client={client}><CheckoutPage courseId="c1" /></QueryClientProvider>);
}
const qrImageFails = async () => (await import("qrcode")).default.toDataURL.mockRejectedValueOnce(new Error("no canvas"));
const createButton = () => screen.getByRole("button", { name: /Create QR code/ });
const tick = (ms) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    for (const m of [push, checkout, getOrder, syncOrder, refetchCourse, invalidateOwnership]) m.mockReset();
    search.value = "";
    getOrder.mockResolvedValue({ id: "o1", method: "gateway", status: "pending" });
    syncOrder.mockResolvedValue(null);
    state.course = course(["vietqr"]);
});
afterEach(() => {
    cleanup();
    vi.useRealTimers();
});

describe("CheckoutPage", () => {
    it("opening the page and choosing a method calls no API", async () => {
        state.course = course(["vietqr", "card"]);
        await renderPage();
        expect(screen.getByRole("radiogroup", { name: "Payment method" })).toBeTruthy();
        fireEvent.click(screen.getByRole("radio", { name: /International card/ }));
        expect(screen.getByText("Card payments are currently unavailable")).toBeTruthy();
        fireEvent.click(screen.getByRole("radio", { name: /VietQR/ }));
        expect(checkout).not.toHaveBeenCalled();
        expect(getOrder).not.toHaveBeenCalled();
    });

    it("one method: picker hidden and that method preselected", async () => {
        await renderPage();
        expect(screen.queryByRole("radiogroup")).toBeNull();
        expect(createButton()).toBeTruthy();
    });

    it("owned course shows 'Open course' and no form", async () => {
        state.course = course(["vietqr"], { owned: true });
        await renderPage();
        expect(screen.getByRole("link", { name: "Open course" })).toBeTruthy();
        expect(screen.queryByRole("button", { name: /Create QR code/ })).toBeNull();
    });

    it("no methods: says payments are not open and shows no form", async () => {
        state.course = course([]);
        await renderPage();
        expect(screen.getByText("Payments are not open yet.")).toBeTruthy();
        expect(screen.queryByRole("button", { name: /Create QR code/ })).toBeNull();
    });

    it("?method=card opens the card method; an unknown or disabled method falls back to the first", async () => {
        state.course = course(["vietqr", "card"]);
        search.value = "method=card";
        await renderPage();
        expect(screen.getByRole("radio", { name: /International card/ }).getAttribute("aria-checked")).toBe("true");
        expect(screen.queryByRole("button", { name: /Create QR code/ })).toBeNull();
        cleanup();
        search.value = "method=bogus";
        await renderPage();
        expect(createButton()).toBeTruthy();
        cleanup();
        state.course = course(["vietqr"]);
        search.value = "method=card";
        await renderPage();
        expect(createButton()).toBeTruthy();
    });

    it("a free or points-only course says it is not for sale and links back; 'not open' stays for premium", async () => {
        for (const extra of [{ access_model: "free", offers: undefined }, { access_model: "points", offers: { points: { amount: 500 } } }]) {
            state.course = course(null, extra);
            await renderPage();
            expect(screen.getByText(/not sold separately/)).toBeTruthy();
            expect(screen.queryByText("Payments are not open yet.")).toBeNull();
            expect(screen.getAllByRole("link", { name: /Back to course/ }).some((a) => a.getAttribute("href") === "/course/c1")).toBe(true);
            cleanup();
        }
    });

    it("ORDER_CHANGED shows the price-changed problem with a price refresh action", async () => {
        checkout.mockRejectedValueOnce(Object.assign(new Error("changed"), { status: 409, data: { code: "ORDER_CHANGED" } }));
        await renderPage();
        fireEvent.click(createButton());
        const alert = await screen.findByRole("alert");
        expect(alert.textContent).toContain("The price has changed");
        expect(alert.textContent).toContain("Refresh the price and try again");
        fireEvent.click(screen.getByRole("button", { name: "Refresh price" }));
        expect(refetchCourse).toHaveBeenCalled();
    });

    it("ALREADY_OWNED refreshes the cached ownership", async () => {
        checkout.mockRejectedValueOnce(Object.assign(new Error("owned"), { status: 409, data: { code: "ALREADY_OWNED" } }));
        await renderPage();
        fireEvent.click(createButton());
        await screen.findByRole("alert");
        expect(invalidateOwnership).toHaveBeenCalledWith(expect.anything(), "c1");
    });

    it("QR: one call even on double click; renders the QR with label, amount, description and countdown", async () => {
        checkout.mockResolvedValue(qr());
        await renderPage();
        fireEvent.click(createButton());
        fireEvent.click(createButton());
        const img = await screen.findByRole("img", { name: /VietQR code to pay/ });
        expect(img.getAttribute("src")).toMatch(/^data:image\/png/);
        expect(checkout).toHaveBeenCalledTimes(1);
        expect(checkout.mock.calls[0][0]).toMatchObject({ courseId: "c1", method: "vietqr" });
        expect(screen.getAllByText("CD123").length).toBeGreaterThan(0);
        expect(screen.getByText(/Expires in 30:00|Expires in 29:5\d/)).toBeTruthy();
        expect(screen.getByText(/Waiting for the bank/)).toBeTruthy();
    });

    it("countdown at zero shows 'Create a new code', which calls checkout with a new idempotency key", async () => {
        checkout.mockResolvedValueOnce(qr({ expiresAt: new Date(Date.now() + 5000).toISOString() }));
        checkout.mockResolvedValueOnce(qr({ orderId: "o2" }));
        await renderPage();
        fireEvent.click(createButton());
        await screen.findByRole("img", { name: /VietQR code to pay/ });
        await tick(6000);
        fireEvent.click(await screen.findByRole("button", { name: "Create a new code" }));
        await waitFor(() => expect(checkout).toHaveBeenCalledTimes(2));
        expect(checkout.mock.calls[1][0].idempotencyKey).not.toBe(checkout.mock.calls[0][0].idempotencyKey);
    });

    it("a reused payOS order shows the earlier-code line and the payOS link, with no countdown", async () => {
        checkout.mockResolvedValue({ orderId: "o1", kind: "redirect", checkoutUrl: "https://pay.payos.vn/web/x", amountMinor: 249000, currency: "VND" });
        await renderPage();
        fireEvent.click(createButton());
        expect(await screen.findByText("QR code created earlier")).toBeTruthy();
        expect(screen.getByRole("link", { name: /Open payOS page/ }).getAttribute("href")).toBe("https://pay.payos.vn/web/x");
        expect(screen.queryByText(/Expires in/)).toBeNull();
        expect(push).not.toHaveBeenCalled();
    });

    it("mock redirect goes to the mock page; kind order goes to the order page", async () => {
        checkout.mockResolvedValueOnce({ orderId: "o1", kind: "redirect", checkoutUrl: "/checkout/mock/o1" });
        await renderPage();
        fireEvent.click(createButton());
        await waitFor(() => expect(push).toHaveBeenCalledWith("/checkout/mock/o1"));
        cleanup();
        push.mockReset();
        checkout.mockResolvedValueOnce({ orderId: "o9", kind: "order" });
        await renderPage();
        fireEvent.click(createButton());
        await waitFor(() => expect(push).toHaveBeenCalledWith("/orders/o9"));
    });

    it("polls the order while waiting and opens the order page when it completes", async () => {
        checkout.mockResolvedValue(qr());
        await renderPage();
        fireEvent.click(createButton());
        await screen.findByRole("img", { name: /VietQR code to pay/ });
        expect(push).not.toHaveBeenCalled();
        getOrder.mockResolvedValue({ id: "o1", method: "gateway", status: "completed" });
        await tick(3500);
        await waitFor(() => expect(push).toHaveBeenCalledWith("/orders/o1"));
        expect(syncOrder.mock.calls.length).toBeLessThanOrEqual(6);
    });

    it("PAYMENTS_DISABLED shows the note in the method block and hides the confirm button", async () => {
        checkout.mockRejectedValue(Object.assign(new Error("off"), { status: 503, data: { code: "PAYMENTS_DISABLED" } }));
        await renderPage();
        fireEvent.click(createButton());
        expect(await screen.findByText("Payments are not open yet.")).toBeTruthy();
        expect(screen.queryByRole("button", { name: /Create QR code/ })).toBeNull();
    });

    it("a failed call shows the problem with a retry that reuses nothing wrong", async () => {
        checkout.mockRejectedValueOnce(Object.assign(new Error("down"), { status: 502, data: { code: "PROVIDER_UNAVAILABLE" } }));
        checkout.mockResolvedValueOnce(qr());
        await renderPage();
        fireEvent.click(createButton());
        expect(await screen.findByRole("alert")).toBeTruthy();
        fireEvent.click(screen.getByRole("button", { name: "Try again" }));
        await screen.findByRole("img", { name: /VietQR code to pay/ });
        // PROVIDER_UNAVAILABLE drops the key: the retry uses a new one.
        expect(checkout.mock.calls[1][0].idempotencyKey).not.toBe(checkout.mock.calls[0][0].idempotencyKey);
    });

    it("ORDER_CHANGED drops the key: the retry uses a new one", async () => {
        checkout.mockRejectedValueOnce(Object.assign(new Error("changed"), { status: 409, data: { code: "ORDER_CHANGED" } }));
        checkout.mockResolvedValueOnce(qr());
        await renderPage();
        fireEvent.click(createButton());
        expect(await screen.findByRole("alert")).toBeTruthy();
        fireEvent.click(createButton()); // the alert offers a price refresh; the learner pays again from the button
        await screen.findByRole("img", { name: /VietQR code to pay/ });
        expect(checkout.mock.calls[1][0].idempotencyKey).not.toBe(checkout.mock.calls[0][0].idempotencyKey);
    });

    it("a fresh QR never flashes as expired", async () => {
        checkout.mockResolvedValue(qr());
        await renderPage();
        // Record every DOM state: the flash lasts only until the first effect runs.
        let flashed = false;
        const watch = new MutationObserver(() => { flashed ||= /has expired|Create a new code/.test(document.body.textContent); });
        watch.observe(document.body, { childList: true, subtree: true, characterData: true });
        fireEvent.click(createButton());
        await screen.findByText(/Expires in/);
        watch.disconnect();
        expect(flashed).toBe(false);
        expect(screen.queryByText("This code has expired")).toBeNull();
        expect(screen.queryByRole("button", { name: "Create a new code" })).toBeNull();
    });

    it("a QR image failure shows a problem and keeps the payOS link", async () => {
        await qrImageFails();
        checkout.mockResolvedValue(qr());
        await renderPage();
        fireEvent.click(createButton());
        expect(await screen.findByText("We could not draw the QR code")).toBeTruthy();
        expect(screen.getByRole("link", { name: /Open payOS page/ })).toBeTruthy();
    });

    it("layout: summary beside the form from lg, above it below lg", async () => {
        state.course = course(["vietqr", "card"]);
        await renderPage();
        const summary = screen.getByRole("complementary");
        expect(summary.className).toContain("lg:order-2");
        expect(summary.parentElement.className).toContain("lg:grid-cols-");
        expect(summary.compareDocumentPosition(screen.getByRole("radiogroup", { name: "Payment method" }))
            & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });
});

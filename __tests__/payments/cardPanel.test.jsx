// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const push = vi.fn();
vi.mock("next/navigation", () => ({
    useSearchParams: () => new URLSearchParams(),
    useRouter: () => ({ push, replace: vi.fn() }),
    usePathname: () => "/checkout/c1",
}));
vi.mock("next-auth/react", () => ({ useSession: () => ({ status: "authenticated", data: {} }) }));
vi.mock("@/contexts/appContext", () => ({ useApp: () => ({ showAlert: vi.fn() }) }));
vi.mock("@/mutations/course.mutation", () => ({ useCourseRegister: () => ({ isPending: false, mutateAsync: vi.fn() }) }));
vi.mock("qrcode", () => ({ default: { toDataURL: vi.fn(async () => "data:image/png;base64,AAAA") } }));
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => false }));
vi.mock("@/components/ui/alert", () => ({ notify: vi.fn() }));

const state = { course: null };
vi.mock("@/hooks/useCourseDetails", () => ({
    useCourseDetails: () => ({ data: state.course, isLoading: false, error: null, refetch: vi.fn(), viewerPending: false }),
}));

const checkout = vi.fn();
vi.mock("@/clients/premium.client", async (importOriginal) => ({
    ...(await importOriginal()),
    commerceClient: { checkout: (a) => checkout(a), getOrder: vi.fn(), syncOrder: vi.fn(), getEntitlements: vi.fn() },
}));

// Stripe mocks: each card field is a button that reports `complete` when clicked.
const confirmCardPayment = vi.fn();
const loadStripe = vi.fn();
vi.mock("@stripe/stripe-js/pure", () => ({ loadStripe: (...a) => loadStripe(...a) }));
vi.mock("@stripe/react-stripe-js", () => {
    const field = (name) => {
        function Field({ onChange, id }) {
            return <button type="button" id={id} data-testid={name} onClick={() => onChange?.({ complete: true })}>{name}</button>;
        }
        return Field;
    };
    return {
        Elements: ({ children }) => <div>{children}</div>,
        CardNumberElement: field("number"),
        CardExpiryElement: field("expiry"),
        CardCvcElement: field("cvc"),
        useStripe: () => ({ confirmCardPayment }),
        useElements: () => ({ getElement: () => "CARD_ELEMENT" }),
    };
});

const course = (methods) => ({
    id: "c1", title: "Node", access_model: "premium", owned: false, publish_status: "published",
    offers: { money: { amountMinor: 249000, currency: "VND", methods } },
});
const card = (extra = {}) => ({ orderId: "o1", kind: "card", clientSecret: "pi_1_secret_x", amountMinor: 249000, currency: "VND", ...extra });

const money = { amountMinor: 249000, currency: "VND", methods: ["card"] };
let client;
let keys = 0;
const wrap = (ui) => <QueryClientProvider client={client}>{ui}</QueryClientProvider>;
async function renderPanel(onProblem = vi.fn()) {
    const { CardPanel } = await import("@/components/commerce/checkout/cardPanel");
    render(wrap(<CardPanel courseId="c1" course={course(["card"])} money={money} onProblem={onProblem} />));
    return onProblem;
}
async function renderPage() {
    const { default: CheckoutPage } = await import("@/components/commerce/checkout/checkoutPage");
    return render(wrap(<CheckoutPage courseId="c1" />));
}
const payButton = () => screen.findByRole("button", { name: /^Pay / });
const fillCard = async () => {
    for (const id of ["number", "expiry", "cvc"]) fireEvent.click(await screen.findByTestId(id));
};

beforeEach(() => {
    vi.stubEnv("NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY", `pk_test_${++keys}`); // a new key per test: the load is memoised per key
    for (const m of [push, checkout, confirmCardPayment, loadStripe]) m.mockReset();
    loadStripe.mockResolvedValue({ stub: true });
    client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
});
afterEach(() => {
    cleanup();
    vi.unstubAllEnvs();
});

describe("CardPanel", () => {
    it("does not load Stripe.js until the card method is shown", async () => {
        state.course = course(["vietqr", "card"]);
        await renderPage();
        expect(loadStripe).not.toHaveBeenCalled();
        fireEvent.click(screen.getByRole("radio", { name: /International card/ }));
        await payButton();
        expect(loadStripe).toHaveBeenCalledTimes(1);
        expect(loadStripe).toHaveBeenCalledWith(process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY);
        expect(checkout).not.toHaveBeenCalled();
    });

    it("button disabled until number, expiry and CVC all report complete", async () => {
        await renderPanel();
        const pay = await payButton();
        expect(pay.disabled).toBe(true);
        fireEvent.click(screen.getByTestId("number"));
        fireEvent.click(screen.getByTestId("expiry"));
        expect(pay.disabled).toBe(true);
        fireEvent.click(screen.getByTestId("cvc"));
        expect(pay.disabled).toBe(false);
    });

    it("click: one checkout call, then confirmCardPayment(clientSecret, { payment_method: { card } }), then /orders/<id>", async () => {
        checkout.mockResolvedValue(card());
        confirmCardPayment.mockResolvedValue({ paymentIntent: { status: "succeeded" } });
        await renderPanel();
        await fillCard();
        const pay = await payButton();
        fireEvent.click(pay);
        fireEvent.click(pay);
        await waitFor(() => expect(push).toHaveBeenCalledWith("/orders/o1"));
        expect(pay.disabled).toBe(true); // stays pending while the order page opens
        expect(checkout).toHaveBeenCalledTimes(1);
        expect(checkout.mock.calls[0][0]).toMatchObject({ courseId: "c1", method: "card" });
        expect(confirmCardPayment).toHaveBeenCalledTimes(1);
        expect(confirmCardPayment).toHaveBeenCalledWith("pi_1_secret_x", { payment_method: { card: "CARD_ELEMENT" } });
    });

    it("declined card shows the error and a second attempt reuses the same idempotency key and clientSecret", async () => {
        checkout.mockResolvedValue(card());
        confirmCardPayment
            .mockResolvedValueOnce({ error: { message: "Your card was declined." } })
            .mockResolvedValueOnce({ paymentIntent: { status: "succeeded" } });
        const onProblem = await renderPanel();
        await fillCard();
        fireEvent.click(await payButton());
        await waitFor(() => expect(onProblem).toHaveBeenCalledWith(
            expect.objectContaining({ code: "CARD_DECLINED", message: "Your card was declined." }), expect.any(Function)));
        expect(push).not.toHaveBeenCalled();

        fireEvent.click(await payButton());
        await waitFor(() => expect(push).toHaveBeenCalledWith("/orders/o1"));
        expect(checkout).toHaveBeenCalledTimes(2);
        expect(checkout.mock.calls[1][0].idempotencyKey).toBe(checkout.mock.calls[0][0].idempotencyKey);
        expect(confirmCardPayment.mock.calls.map((c) => c[0])).toEqual(["pi_1_secret_x", "pi_1_secret_x"]);
    });

    it("price in the response differs from the displayed one: no confirmCardPayment, shows 'Price has changed', refetches details", async () => {
        checkout.mockResolvedValue(card({ amountMinor: 299000 }));
        const invalidate = vi.spyOn(client, "invalidateQueries");
        const onProblem = await renderPanel();
        await fillCard();
        fireEvent.click(await payButton());
        await waitFor(() => expect(onProblem).toHaveBeenCalledWith(
            expect.objectContaining({ code: "OFFER_UNAVAILABLE", title: expect.stringMatching(/price has changed/i) })));
        expect(confirmCardPayment).not.toHaveBeenCalled();
        expect(push).not.toHaveBeenCalled();
        expect(invalidate).toHaveBeenCalledWith({ queryKey: expect.arrayContaining(["details", "c1"]) });
    });

    it("missing publishable key or Stripe.js load failure shows 'Card payments are currently unavailable' and keeps VietQR usable", async () => {
        state.course = course(["vietqr", "card"]);
        vi.stubEnv("NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY", "");
        await renderPage();
        fireEvent.click(screen.getByRole("radio", { name: /International card/ }));
        expect(await screen.findByText("Card payments are currently unavailable")).toBeTruthy();
        expect(loadStripe).not.toHaveBeenCalled();
        fireEvent.click(screen.getByRole("radio", { name: /VietQR/ }));
        expect(screen.getByRole("button", { name: /Create QR code/ })).toBeTruthy();

        cleanup();
        vi.stubEnv("NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY", "pk_test_fails");
        loadStripe.mockRejectedValue(new Error("blocked"));
        await renderPage();
        fireEvent.click(screen.getByRole("radio", { name: /International card/ }));
        expect(await screen.findByText("Card payments are currently unavailable")).toBeTruthy();
        fireEvent.click(screen.getByRole("radio", { name: /VietQR/ }));
        expect(screen.getByRole("button", { name: /Create QR code/ })).toBeTruthy();
    });

    it("kind redirect opens the order page without confirming", async () => {
        checkout.mockResolvedValue({ orderId: "o8", kind: "redirect", checkoutUrl: "https://pay.example/x", amountMinor: 249000, currency: "VND" });
        await renderPanel();
        await fillCard();
        fireEvent.click(await payButton());
        await waitFor(() => expect(push).toHaveBeenCalledWith("/orders/o8"));
        expect(confirmCardPayment).not.toHaveBeenCalled();
    });

    it("ORDER_CHANGED refetches the course details", async () => {
        checkout.mockRejectedValue(Object.assign(new Error("changed"), { status: 409, data: { code: "ORDER_CHANGED" } }));
        const invalidate = vi.spyOn(client, "invalidateQueries");
        const onProblem = await renderPanel();
        await fillCard();
        fireEvent.click(await payButton());
        await waitFor(() => expect(onProblem).toHaveBeenCalled());
        expect(invalidate).toHaveBeenCalledWith({ queryKey: expect.arrayContaining(["details", "c1"]) });
    });

    it("kind order navigates to /orders/<id> without confirming", async () => {
        checkout.mockResolvedValue({ orderId: "o9", kind: "order" });
        await renderPanel();
        await fillCard();
        fireEvent.click(await payButton());
        await waitFor(() => expect(push).toHaveBeenCalledWith("/orders/o9"));
        expect(confirmCardPayment).not.toHaveBeenCalled();
    });
});

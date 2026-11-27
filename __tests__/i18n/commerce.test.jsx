// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

import { setTestLocale } from "@/__tests__/helpers/intl";

const state = { orders: [], wallet: { balance: 1500, transactions: [] }, order: null, tab: null };

vi.mock("next/navigation", () => ({
    useSearchParams: () => new URLSearchParams(state.tab ? { tab: state.tab } : {}),
    useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
    usePathname: () => "/course/c1",
}));
vi.mock("next-auth/react", () => ({ useSession: () => ({ status: "authenticated", data: {} }) }));
vi.mock("@tanstack/react-query", () => ({
    useQuery: () => ({ data: state.order, isLoading: false, isSuccess: true, refetch: vi.fn() }),
    useQueryClient: () => ({}),
    useInfiniteQuery: (key) => (key === "wallet"
        ? { data: { pages: [state.wallet] }, isLoading: false, isSuccess: true }
        : { data: { pages: [{ orders: state.orders }] }, isLoading: false, isSuccess: true }),
}));
vi.mock("@/queries/premium.query", () => ({
    commerceQueries: {
        entitlements: () => ({}),
        wallet: () => "wallet",
        orders: () => "orders",
        order: () => "order",
    },
}));
vi.mock("@/mutations/premium.mutation", () => {
    const mutation = () => ({ isPending: false, mutateAsync: vi.fn(), mutate: vi.fn() });
    return {
        invalidateOwnership: vi.fn(),
        newIdempotencyKey: () => "key",
        useCheckout: mutation,
        useRedeemCourse: mutation,
        useMockPayment: mutation,
        useSyncOrder: mutation,
    };
});
vi.mock("@/mutations/course.mutation", () => ({ useCourseRegister: () => ({ isPending: false, mutateAsync: vi.fn() }) }));
vi.mock("@/contexts/appContext", () => ({ useApp: () => ({ showAlert: vi.fn() }) }));

const course = (extra) => ({ id: "c1", title: "Node", access_model: "premium", owned: false, publish_status: "published", ...extra });
const withOffers = course({ offers: { money: { amountMinor: 249000, currency: "VND" }, points: { amount: 600 } } });

describe("commerce strings in vi", () => {
    beforeEach(() => setTestLocale("vi"));
    afterEach(cleanup);

    it("buy and redeem buttons carry the locale-formatted price", async () => {
        const { PurchaseActions } = await import("@/components/commerce/purchaseActions");
        render(<PurchaseActions courseId="c1" course={withOffers} />);
        const price = new Intl.NumberFormat("vi", { style: "currency", currency: "VND", maximumFractionDigits: 0 }).format(249000);
        expect(screen.getByRole("button", { name: `Mua với giá ${price}` })).toBeTruthy();
        expect(screen.getByRole("button", { name: "Đổi bằng 600 điểm" })).toBeTruthy();
    });

    it("price tag shows Miễn phí, and the premium price with points", async () => {
        const { PriceTag } = await import("@/components/commerce/priceTag");
        const { unmount } = render(<PriceTag course={{ access_model: "free" }} />);
        expect(screen.getByText("Miễn phí")).toBeTruthy();
        unmount();
        render(<PriceTag course={withOffers} />);
        expect(screen.getByText(/^Khóa học Premium, giá .+, hoặc 600 điểm$/)).toBeTruthy();
    });

    it("orders page title and balance line", async () => {
        const { default: OrdersPage } = await import("@/components/commerce/ordersPage");
        render(<OrdersPage viewerId="u1" />);
        expect(screen.getByRole("heading", { level: 1, name: "Đơn hàng và điểm" })).toBeTruthy();
        expect(screen.getByText(/^1\.500 điểm khả dụng\./)).toBeTruthy();
    });

    it("order status page explains a pending order", async () => {
        state.order = { id: "o1", status: "pending", method: "gateway", amountMinor: 249000, currency: "VND", course: { id: "c1", title: "Node" } };
        const { default: OrderStatusPage } = await import("@/components/commerce/orderStatusPage");
        render(<OrderStatusPage orderId="o1" />);
        expect(screen.getByRole("heading", { level: 1, name: "Đang chờ xác nhận thanh toán" })).toBeTruthy();
        expect(screen.getByText("Thẻ/Ngân hàng")).toBeTruthy();
    });

    it("commerceErrorMessage translates by error code", async () => {
        const { useCommerceFormat } = await import("@/components/commerce/useCommerceFormat");
        let message;
        const Probe = () => {
            message = useCommerceFormat().errorMessage({ code: "INSUFFICIENT_POINTS", data: { code: "INSUFFICIENT_POINTS" } });
            return null;
        };
        render(<Probe />);
        expect(message).toBe("Bạn không đủ điểm cho khóa học này.");
    });

    it("points tab translates the source of an earned row", async () => {
        state.tab = "points";
        state.wallet = {
            balance: 10,
            transactions: [
                { id: "t1", type: "earned", direction: "credit", source: "lesson", amount: 10, balanceAfter: 10, createdAt: "2026-01-02T03:04:05Z" },
                { id: "t2", type: "earned", direction: "credit", source: "blog_likes_5", amount: 5, balanceAfter: 15, createdAt: "2026-01-02T03:04:05Z" },
            ],
        };
        const { default: OrdersPage } = await import("@/components/commerce/ordersPage");
        render(<OrdersPage viewerId="u1" />);
        expect(screen.getByText("Nhận từ bài học")).toBeTruthy();
        expect(screen.getByText("Nhận từ lượt thích bài blog")).toBeTruthy();
        state.tab = null;
    });

    it("course price line uses the vi money and points formats", async () => {
        const { coursePrice } = await import("@/components/course/params/courseContent");
        const { useCommerceFormat } = await import("@/components/commerce/useCommerceFormat");
        const { useTranslations } = await import("next-intl");
        let price;
        const Probe = () => {
            price = coursePrice(withOffers, useTranslations("course.detail"), useCommerceFormat());
            return null;
        };
        render(<Probe />);
        expect(price.label.replaceAll(" ", " ")).toContain("249.000 ₫");
        expect(price.label).toContain("600 điểm");
        expect(price.label).not.toContain("pts");
    });
});

// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

import { setTestLocale } from "@/__tests__/helpers/intl";

let mockPath = "/";
vi.mock("next/navigation", () => ({ usePathname: () => mockPath, useSearchParams: () => new URLSearchParams(), useRouter: () => ({}) }));
vi.mock("next-auth/react", () => ({ useSession: () => ({ status: "authenticated", data: { user: { id: "u1" } } }) }));
vi.mock("@tanstack/react-query", () => ({
    useQuery: () => ({ data: { username: "linh", email: "linh@example.com", level: 7, exp: 1200, levelMinExp: 1000, nextLevelMinExp: 2000, points: 340 }, isLoading: false, isError: false }),
    useQueryClient: () => ({}),
}));
vi.mock("@/mutations/auth.mutation", () => ({ useLogOut: () => ({ mutate: vi.fn(), isPending: false }) }));
vi.mock("@/contexts/appContext", () => ({ useApp: () => ({ showAlert: vi.fn() }) }));
vi.mock("@/contexts/themeContext", () => ({ useTheme: () => ({ theme: "light", toggleTheme: vi.fn() }) }));
vi.mock("@/router/useQueryParams", () => ({ useQueryParams: () => vi.fn() }));
vi.mock("@/router/useRouterActions", () => ({ useRouterActions: () => ({ navigateBack: vi.fn(), navigate: vi.fn() }) }));
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => false }));
vi.mock("@/components/ui/notificationCenter", () => ({ default: () => null }));
vi.mock("@/components/chat/messagesNavButton", () => ({ default: () => null }));
vi.mock("@/components/ui/localeSwitcher", () => ({ default: () => null }));
vi.mock("@/components/shadcn/sidebar", () => ({ SidebarTrigger: () => null }));
vi.mock("@/components/shadcn/tooltip", () => ({
    Tooltip: ({ children }) => children,
    TooltipTrigger: ({ children }) => children,
    TooltipContent: () => null,
}));

const { default: Navbar } = await import("@/components/ui/navbar");
const { default: PageNotFound } = await import("@/components/ui/pageNotFound");

describe("app shell strings in vi", () => {
    beforeEach(() => setTestLocale("vi"));
    afterEach(cleanup);

    it("shows the breadcrumb, the account menu name and the level (ICU variable) in Vietnamese", () => {
        render(<Navbar />);
        expect(screen.getByText("Trang chủ")).toBeTruthy();
        expect(screen.getByText("Tài khoản")).toBeTruthy();
        expect(screen.getByText("Cấp 7")).toBeTruthy();
        expect(screen.getByText("340 điểm")).toBeTruthy();
    });

    it("translates the messages and notifications breadcrumbs", () => {
        mockPath = "/messages";
        render(<Navbar />);
        expect(screen.getByText("Tin nhắn")).toBeTruthy();
        cleanup();
        mockPath = "/notifications";
        render(<Navbar />);
        expect(screen.getByText("Thông báo")).toBeTruthy();
        mockPath = "/";
    });

    it("formats compact points with the active locale", async () => {
        const { formatPoints } = await import("@/components/ui/navbar");
        expect(formatPoints(1234, "vi")).toBe("1,2k");
        expect(formatPoints(1234, "en")).toBe("1.2k");
    });

    it("shows the 404 page in Vietnamese", () => {
        render(<PageNotFound />);
        expect(screen.getByRole("heading", { name: "Không tìm thấy trang" })).toBeTruthy();
        expect(screen.getByText(/^Lỗi 404\./)).toBeTruthy();
        expect(screen.getByText("Quay lại")).toBeTruthy();
    });
});

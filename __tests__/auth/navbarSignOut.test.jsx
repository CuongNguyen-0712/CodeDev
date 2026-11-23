// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useSyncExternalStore } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

/**
 * Signing out flips the session to unauthenticated before the logout mutation resolves, which
 * unmounts the account menu. The landing-page load must still happen (it used to hang on the
 * signed-in page until a manual reload).
 */
let status = "authenticated";
const listeners = new Set();
const setStatus = (next) => { status = next; listeners.forEach((l) => l()); };
const useStatus = () => useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => status);

vi.mock("next-auth/react", () => ({ useSession: () => ({ status: useStatus(), data: { user: { id: "u1", sessionId: "s1" } } }) }));
vi.mock("next/navigation", () => ({ usePathname: () => "/home", useSearchParams: () => new URLSearchParams(), useRouter: () => ({}) }));
vi.mock("@tanstack/react-query", async (importOriginal) => ({
    ...(await importOriginal()),
    useQuery: () => ({ data: { username: "linh", level: 1, points: 0 }, isLoading: false, isError: false }),
}));
const logout = vi.fn(async () => {
    setStatus("unauthenticated");
    await new Promise((resolve) => setTimeout(resolve, 0));
    return { success: true };
});
vi.mock("@/clients/auth.client", () => ({ authClient: { logout: (...args) => logout(...args) } }));
const leaveSignedOut = vi.fn();
vi.mock("@/lib/authNavigation", () => ({ leaveSignedOut: (...args) => leaveSignedOut(...args), LANDING_PATH: "/" }));
vi.mock("@/components/shadcn/dropdown-menu", () => {
    const Pass = ({ children }) => children ?? null;
    return {
        DropdownMenu: Pass, DropdownMenuTrigger: Pass, DropdownMenuContent: Pass, DropdownMenuLabel: Pass,
        DropdownMenuGroup: Pass, DropdownMenuSeparator: () => null,
        DropdownMenuItem: ({ children, onSelect, asChild }) => asChild ? children : <button type="button" onClick={onSelect}>{children}</button>,
    };
});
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

describe("navbar sign out", () => {
    afterEach(async () => { cleanup(); (await import("@/lib/logoutState")).resetLogout(); });

    it("leaves for the landing page although the account menu unmounts first", async () => {
        render(<QueryClientProvider client={new QueryClient()}><Navbar /></QueryClientProvider>);
        await act(async () => fireEvent.click(screen.getByRole("button", { name: /log out/i })));
        await waitFor(() => expect(leaveSignedOut).toHaveBeenCalledTimes(1));
        expect(leaveSignedOut.mock.calls[0][1]).toEqual({ target: "/", userId: "u1", sessionId: "s1" });
    });

    it("requires confirmation before leaving after a network failure", async () => {
        setStatus("authenticated");
        leaveSignedOut.mockClear();
        logout.mockRejectedValueOnce(new TypeError("offline"));

        render(<QueryClientProvider client={new QueryClient()}><Navbar /></QueryClientProvider>);
        fireEvent.click(screen.getByRole("button", { name: /log out/i }));
        const retry = await screen.findByRole("button", { name: "Retry sign-out" });
        expect(screen.queryByRole("dialog")).toBeNull();
        expect(leaveSignedOut).not.toHaveBeenCalled();
        await act(async () => fireEvent.click(retry));
        await waitFor(() => expect(leaveSignedOut).toHaveBeenCalledTimes(1));
    });
});

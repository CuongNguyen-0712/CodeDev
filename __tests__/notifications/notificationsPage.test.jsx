// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

/** The notifications page header line: it comes from the count query plus the first list page. */
vi.mock("next-auth/react", () => ({ useSession: () => ({ status: "authenticated", data: { user: { id: "u1" } } }) }));
vi.mock("next/navigation", () => ({
    usePathname: () => "/notifications",
    useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
    useSearchParams: () => new URLSearchParams(),
}));

const getNotifications = vi.fn();
const getUnreadNotificationCount = vi.fn();
vi.mock("@/actions/user.actions", () => ({ markNotificationsAction: vi.fn(async () => ({ success: true, data: { updated: 0 } })) }));
vi.mock("@/clients/user.client", () => ({
    userClient: {
        getNotifications: (params) => getNotifications(params),
        getUnreadNotificationCount: () => getUnreadNotificationCount(),
    },
}));

const { default: NotificationsPage } = await import("@/components/notifications/notificationsPage");

const item = { id: "n1", kind: "announcement", title: "Maintenance", message: "Down at 22:00", link: "/help", read: false, createdAt: new Date().toISOString() };

beforeAll(() => {
    window.matchMedia ??= () => ({ matches: false, addEventListener() { }, removeEventListener() { } });
    window.ResizeObserver ??= class { observe() { } unobserve() { } disconnect() { } };
});
afterEach(() => { cleanup(); getNotifications.mockReset(); getUnreadNotificationCount.mockReset(); });

function renderPage({ count, items }) {
    getNotifications.mockResolvedValue({ items, hasMore: false, nextCursor: null });
    getUnreadNotificationCount.mockImplementation(count);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const view = render(<QueryClientProvider client={client}><NotificationsPage viewerId="u1" /></QueryClientProvider>);
    return { ...view, header: view.container.querySelector("header") };
}
const settle = () => new Promise((r) => setTimeout(r, 30));
const fails = async () => { throw new Error("boom"); };

describe("NotificationsPage header line", () => {
    it("shows the unread count", async () => {
        renderPage({ count: async () => 3, items: [item] });
        expect(await screen.findByText("3 unread")).toBeTruthy();
    });

    it("shows neither skeleton nor text when the count fails and the list has items", async () => {
        const { header } = renderPage({ count: fails, items: [item] });
        await screen.findByText("Maintenance");
        await settle();
        expect(screen.queryByText("You're all caught up")).toBeNull();
        expect(screen.queryByText("No notifications yet")).toBeNull();
        expect(header.querySelector('[data-slot="skeleton"]')).toBeNull();
        expect(header.querySelector("p")).toBeNull();
    });

    it("shows 'No notifications yet' in the header when the count fails and the list is empty", async () => {
        const { header } = renderPage({ count: fails, items: [] });
        await screen.findAllByText("No notifications yet");
        await settle();
        expect(header.querySelector("p")?.textContent).toBe("No notifications yet");
    });

    it("shows the skeleton while the count is pending", async () => {
        const { header } = renderPage({ count: () => new Promise(() => { }), items: [item] });
        await screen.findByText("Maintenance");
        await settle();
        expect(header.querySelector('[data-slot="skeleton"]')).not.toBeNull();
        expect(header.querySelector("p")).toBeNull();
    });
});

// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

import { setTestLocale } from "@/__tests__/helpers/intl";
import { TooltipProvider } from "@/components/shadcn/tooltip";

const me = { id: "u1", username: "ann", name: "Ann", email: "a@b.c", email_verified: false };
const sessions = [
    { id: 1, browser: "Chrome", os: "Windows", current: true, lastActiveAt: new Date().toISOString(), createdAt: "2026-01-02T00:00:00Z" },
    { id: 2, browser: "Firefox", os: "Linux", current: false, lastActiveAt: new Date(Date.now() - 3 * 3600_000).toISOString(), createdAt: "2026-01-02T00:00:00Z" },
];
let unread = 0;

vi.mock("next-auth/react", () => ({ useSession: () => ({ status: "authenticated", data: { user: { id: "u1" } } }) }));
vi.mock("@/contexts/appContext", () => ({ useApp: () => ({ showAlert: vi.fn() }) }));
vi.mock("@tanstack/react-query", () => ({
    useQuery: (options) => {
        const key = options?.queryKey?.join(".") ?? "";
        if (key.includes("sessions")) return { data: sessions, isLoading: false, isError: false };
        if (key.includes("count")) return { data: unread, isLoading: false, isError: false };
        if (key.includes("me")) return { data: me, isLoading: false, isError: false };
        return { data: undefined, isLoading: false, isError: false };
    },
    useInfiniteQuery: () => ({ data: { pages: [{ items: [] }] }, isLoading: false, isError: false }),
    useQueryClient: () => ({ invalidateQueries: vi.fn(), prefetchInfiniteQuery: vi.fn(), getQueryData: vi.fn() }),
}));
vi.mock("@/mutations/user.mutation", () => ({
    useMarkNotificationsRead: () => ({ mutate: vi.fn(), isPending: false }),
    useRevokeSession: () => ({ mutate: vi.fn(), isPending: false }),
    useRevokeOtherSessions: () => ({ mutate: vi.fn(), isPending: false }),
    useUpdatePrivacy: () => ({ mutate: vi.fn(), isPending: false }),
    useDeleteAvatar: () => ({ mutate: vi.fn(), isPending: false }),
    useRestoreAvatar: () => ({ mutate: vi.fn(), isPending: false }),
}));
vi.mock("@/mutations/chat.mutation", () => ({ useUnblockUser: () => ({ mutate: vi.fn(), isPending: false }) }));
vi.mock("@/mutations/premium.mutation", () => ({ useUpdatePreferences: () => ({ mutateAsync: vi.fn(), isPending: false }) }));
vi.mock("@/mutations/auth.mutation", () => ({ useLogOut: () => ({ mutateAsync: vi.fn() }) }));
vi.mock("@/components/settings/avatarHistory", () => ({ default: () => null }));

const { default: SettingsPage } = await import("@/components/settings/settingsPage");
const { default: NotificationCenter } = await import("@/components/ui/notificationCenter");

beforeAll(() => {
    window.matchMedia ??= () => ({ matches: false, addEventListener() { }, removeEventListener() { } });
    window.ResizeObserver ??= class { observe() { } unobserve() { } disconnect() { } };
});

describe("settings and notification strings in vi", () => {
    beforeEach(() => { setTestLocale("vi"); unread = 0; });
    afterEach(cleanup);

    it("shows the page title, section titles and session lines", () => {
        render(<SettingsPage viewerId="u1" />);
        expect(screen.getByText("Cài đặt")).toBeTruthy();
        expect(screen.getByText("Ảnh hồ sơ")).toBeTruthy();
        expect(screen.getByText("Thông tin cá nhân")).toBeTruthy();
        expect(screen.getByText("Chrome trên Windows")).toBeTruthy();
        expect(screen.getByText("Thiết bị này")).toBeTruthy();
        expect(screen.getAllByText(/Hoạt động lần cuối/).length).toBe(2);
        expect(screen.getByText(/Hoạt động lần cuối 3 giờ trước/)).toBeTruthy();
        expect(screen.getAllByText(/Đăng nhập 2\/1\/2026/).length).toBe(2);
    });

    it("shows the empty bell and the unread label", () => {
        unread = 3;
        render(<TooltipProvider><NotificationCenter /></TooltipProvider>);
        expect(screen.getByLabelText("Thông báo (3 chưa đọc)")).toBeTruthy();
    });
});

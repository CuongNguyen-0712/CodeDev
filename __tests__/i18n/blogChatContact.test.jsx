// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import { setTestLocale } from "@/__tests__/helpers/intl";
import { formatRelative } from "@/lib/format";

let unread = { unread: 3, requests: 0 };

vi.mock("@/clients/chat.client", () => ({
    chatClient: { getUnread: async () => unread, getInbox: async () => ({ items: [], nextCursor: null }) },
}));
vi.mock("next-auth/react", () => ({ useSession: () => ({ data: { user: { id: "P1" } }, status: "authenticated" }) }));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(), useRouter: () => ({ push: vi.fn() }), usePathname: () => "/" }));
vi.mock("@/components/shadcn/tooltip", () => ({
    Tooltip: ({ children }) => <>{children}</>,
    TooltipTrigger: ({ children }) => <>{children}</>,
    TooltipContent: () => null,
}));
vi.mock("@/mutations/chat.mutation", () => ({
    useCreateChatUpload: () => ({ mutateAsync: vi.fn() }),
    useTypingPing: () => vi.fn(),
}));
vi.mock("@/components/ui/alert", () => ({ showAlert: vi.fn() }));
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };

const { default: Blog } = await import("@/components/blog/blog");
const { default: Inbox } = await import("@/components/chat/inbox");
const { default: Composer } = await import("@/components/chat/composer");
const { default: MessagesNavButton } = await import("@/components/chat/messagesNavButton");
const { ContactSkeleton } = await import("@/components/contact/contactPage");
const { PersonList } = await import("@/components/contact/personRow");
const { ConversationRow } = await import("@/components/chat/conversationRow");
const { previewLabel } = await import("@/lib/chat/previewLabel");

const withQuery = (ui) => render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>,
);

beforeEach(() => setTestLocale("vi"));
afterEach(cleanup);

describe("blog, chat and contact strings in vi", () => {
    it("blog feed: empty state and the topic title with its variable", () => {
        render(<Blog initial={{ items: [], nextCursor: null }} filters={{ tag: "security", sort: "new", q: null }} topics={[{ name: "security", posts: 0 }]} />);
        expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Bài viết về Bảo mật");
        expect(screen.getByText("Chưa có bài viết về Bảo mật")).toBeTruthy();
        expect(screen.getAllByText("Tất cả bài viết").length).toBeGreaterThan(0);
    });

    it("empty inbox sentence and the unread label", async () => {
        withQuery(<><MessagesNavButton /><Inbox activeId={null} /></>);
        expect(await screen.findByText("Chưa có cuộc trò chuyện nào")).toBeTruthy();
        expect(await screen.findByRole("link", { name: "Tin nhắn, 3 chưa đọc" })).toBeTruthy();
    });

    it("composer placeholder", () => {
        withQuery(<Composer />);
        expect(screen.getByPlaceholderText("Viết tin nhắn")).toBeTruthy();
    });

    it("contacts frame", () => {
        render(<ContactSkeleton tab="friends" />);
        expect(screen.getByText("Danh bạ")).toBeTruthy();
        expect(screen.getByPlaceholderText("Tìm bạn bè của bạn...")).toBeTruthy();
    });

    it("team invitation list footer uses the translated noun", () => {
        const query = { isLoading: false, isError: false, data: { pages: [{ items: [{ id: 1 }] }] }, hasNextPage: true, isFetchingNextPage: true };
        render(<PersonList query={query} noun="teamInvitations" errorTitle="x" empty={null} renderRow={(i) => <li key={i.id}>row</li>} />);
        expect(screen.getByText("Đang tải thêm lời mời vào nhóm...")).toBeTruthy();
    });

    it("server preview tokens render translated; user text is untouched", () => {
        const item = { id: "c1", kind: "direct", title: "Ada", lastMessage: { preview: "This message was unsent" }, unread: false };
        render(<ConversationRow item={item} />);
        expect(screen.getByText("Tin nhắn này đã được thu hồi")).toBeTruthy();
        const t = (k) => k;
        expect(previewLabel("[image]", t)).toBe("preview.image");
        expect(previewLabel("hello", t)).toBe("hello");
    });

    it("relative times follow the locale", () => {
        const threeHoursAgo = new Date(Date.now() - 3 * 3600_000).toISOString();
        expect(formatRelative(threeHoursAgo, "vi")).toBe("3 giờ trước");
        expect(formatRelative(threeHoursAgo)).toBe("3 hours ago");
        expect(formatRelative(new Date().toISOString(), "vi")).toBe("bây giờ");
        expect(formatRelative(new Date().toISOString(), "en")).toBe("just now");
    });
});

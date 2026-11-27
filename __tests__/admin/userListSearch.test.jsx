// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";

let params = new URLSearchParams("q=ann");
vi.mock("next/navigation", () => ({
    useSearchParams: () => params,
    useRouter: () => ({ replace: vi.fn() }),
    usePathname: () => "/admin/users",
}));
vi.mock("@/clients/premium.client", () => ({ adminClient: { listUsers: vi.fn().mockResolvedValue({ items: [], nextCursor: null, counts: { all: 0 } }) } }));

const { default: UserList } = await import("@/components/admin/users/userList");

afterEach(cleanup);

const tree = () => (
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <UserList />
    </QueryClientProvider>
);

describe("UserList search", () => {
    it("follows the URL q (Back or a link) instead of keeping what was typed", () => {
        const { rerender } = render(tree());
        expect(screen.getByRole("searchbox").value).toBe("ann");
        params = new URLSearchParams("q=bob");
        rerender(tree());
        expect(screen.getByRole("searchbox").value).toBe("bob");
    });
});

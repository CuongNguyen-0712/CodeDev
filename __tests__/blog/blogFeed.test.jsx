// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

vi.mock("next-auth/react", () => ({ useSession: () => ({ status: "unauthenticated", data: null }) }));
vi.mock("@/clients/blog.client", () => ({ blogClient: { getFeedState: vi.fn().mockResolvedValue({ ids: [], counts: {} }), getList: vi.fn() } }));
vi.mock("@/i18n/navigation", () => ({
    Link: ({ href, ...p }) => <a href={href} {...p} />,
    useRouter: () => ({ push: vi.fn() }),
}));

const { default: Blog } = await import("@/components/blog/blog");
const { blogClient } = await import("@/clients/blog.client");

afterEach(cleanup);

const post = (id, extra) => ({ id, slug: id, title: `Title ${id}`, excerpt: "x", tags: ["frontend"], cover: null, readingMinutes: 3, likeCount: 0, commentCount: 0, author: { id: "usr_a", username: "ann", image: null }, ...extra });
const MAJORS = ["frontend", "backend", "mobile", "devops", "cloud", "database", "ai-ml", "data", "security", "testing", "algorithms", "career"];
const topics = MAJORS.map((name) => ({ name, posts: { frontend: 3, database: 1 }[name] ?? 0 }));
const filters = { tag: null, sort: "new", q: null };
const tree = (props) => (
    <QueryClientProvider client={new QueryClient()}>
        <Blog initial={{ items: [post("a"), post("b")], nextCursor: null }} filters={filters} topics={topics} featured={null} {...props} />
    </QueryClientProvider>
);
const show = (props) => render(tree(props));

describe("Blog feed", () => {
    it("opens with the app's left-aligned page header and no eyebrow chip", () => {
        const { container } = show();
        const header = container.querySelector("header");
        expect(header.querySelector("h1")).toBeTruthy();
        expect(header.querySelector("[data-slot='badge']")).toBeNull();
        expect(header.textContent).not.toMatch(/CodeDev Blog/);
        expect(header.className).toContain("sm:justify-between");
        expect(header.className).not.toContain("text-center");
    });

    it("shows the featured post once and keeps it out of the grid", () => {
        show({ initial: { items: [post("a"), post("b")], nextCursor: null }, featured: post("a") });
        expect(screen.getAllByText("Title a")).toHaveLength(1);
        expect(screen.getByText("Title b")).toBeTruthy();
        expect(screen.getByText("Featured this week")).toBeTruthy();
    });

    it("a search shows its results line and no featured post", () => {
        show({ filters: { ...filters, q: "react" }, featured: post("a") });
        expect(screen.getByText(/Results for/).textContent).toContain("react");
        expect(screen.queryByText("Featured this week")).toBeNull();
        expect(screen.getAllByText("Title a")).toHaveLength(1);
    });

    it("no results with a query offers a clear link that keeps tag and sort", () => {
        show({ initial: { items: [], nextCursor: null }, filters: { tag: "frontend", sort: "top", q: "zzz" } });
        const clear = screen.getAllByRole("link", { name: "Clear search" });
        expect(clear.some((a) => a.getAttribute("href") === "/blog?tag=frontend&sort=top")).toBe(true);
        expect(screen.getByRole("heading", { level: 2, name: /zzz/ })).toBeTruthy();
    });

    it("the active topic is aria-current", () => {
        show({ filters: { ...filters, tag: "database" } });
        const current = screen.getAllByRole("link").filter((a) => a.getAttribute("aria-current") === "page");
        expect(current).toHaveLength(1);
        expect(current[0].textContent).toContain("Database");
        expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Posts about Database");
    });

    it("the topic filter lists all 12 majors in order, with a dot in their colour; empty ones stay, muted", () => {
        show();
        const nav = screen.getByRole("navigation", { name: "By topic" });
        const links = within(nav).getAllByRole("link").slice(1);
        expect(links.map((a) => a.getAttribute("href"))).toEqual(MAJORS.map((name) => `/blog?tag=${name}`));
        expect(links[0].textContent).toBe("Frontend3 posts");
        expect(links[0].querySelector("span[aria-hidden='true']").className).toContain("bg-sky-500");
        expect(links[0].className).not.toContain("text-muted-foreground");
        expect(links[11].textContent).toBe("Career0 posts");
        expect(links[11].className).toContain("text-muted-foreground");
    });

    it("lists the majors without counts when the topic counts did not load", () => {
        show({ topics: [] });
        const links = within(screen.getByRole("navigation", { name: "By topic" })).getAllByRole("link");
        expect(links).toHaveLength(13);
        expect(links[1].textContent).toBe("Frontend");
    });

    it("the sort control shows Most liked for sort=top", () => {
        show({ filters: { ...filters, sort: "top" } });
        expect(screen.getByRole("combobox").textContent).toBe("Most liked");
    });
});

describe("search box", () => {
    it("follows the URL query when q changes while mounted", () => {
        const client = new QueryClient();
        const ui = (q) => <QueryClientProvider client={client}><Blog initial={{ items: [post("a")], nextCursor: null }} filters={{ ...filters, q }} topics={topics} featured={null} /></QueryClientProvider>;
        const { rerender } = render(ui("react"));
        expect(screen.getByRole("searchbox").value).toBe("react");
        rerender(ui(null));
        expect(screen.getByRole("searchbox").value).toBe("");
    });
    it("hides the browser's own cancel button: the clear link is the only one", () => {
        render(<QueryClientProvider client={new QueryClient()}><Blog initial={{ items: [post("a")], nextCursor: null }} filters={{ ...filters, q: "react" }} topics={topics} featured={null} /></QueryClientProvider>);
        expect(screen.getByRole("searchbox").className).toContain("[&::-webkit-search-cancel-button]:appearance-none");
        expect(screen.getAllByRole("link", { name: "Clear search" }).length).toBeGreaterThan(0);
    });
});

describe("search focus", () => {
    it("keeps the same focused input when q changes", () => {
        const client = new QueryClient();
        const ui = (q) => <QueryClientProvider client={client}><Blog initial={{ items: [post("a")], nextCursor: null }} filters={{ ...filters, q }} topics={topics} featured={null} /></QueryClientProvider>;
        const { rerender } = render(ui("react"));
        const input = screen.getByRole("searchbox");
        input.focus();
        rerender(ui("vue"));
        expect(screen.getByRole("searchbox")).toBe(input);
        expect(document.activeElement).toBe(input);
        expect(input.value).toBe("vue");
    });
});

describe("LoadMore", () => {
    it("skips ids already shown and ids repeated across pages", async () => {
        blogClient.getList.mockResolvedValueOnce({ items: [post("b"), post("c")], nextCursor: "n" });
        show({ initial: { items: [post("a"), post("b")], nextCursor: "c1" } });
        fireEvent.click(screen.getByRole("button", { name: "Load more" }));
        await screen.findByText("Title c");
        expect(screen.getAllByText("Title b")).toHaveLength(1);
    });
    it("appends loaded cards to the first page's grid list, so the grid has no hole", async () => {
        blogClient.getList.mockResolvedValueOnce({ items: [post("c")], nextCursor: null });
        show({ initial: { items: [post("a"), post("b")], nextCursor: "c1" } });
        fireEvent.click(screen.getByRole("button", { name: "Load more" }));
        const loaded = await screen.findByText("Title c");
        expect(loaded.closest("ul")).toBe(screen.getByText("Title a").closest("ul"));
        expect(screen.queryByRole("button", { name: "Load more" })).toBeNull();
    });
});

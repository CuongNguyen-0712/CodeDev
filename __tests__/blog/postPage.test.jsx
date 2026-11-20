// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import blog from "@/messages/en/blog.json";

vi.mock("@/clients/blog.client", () => ({ blogClient: { getFeedState: vi.fn().mockResolvedValue({ ids: [], counts: {} }) } }));
vi.mock("@/i18n/navigation", () => ({ Link: ({ href, ...p }) => <a href={href} {...p} /> }));
// Viewer islands are out of scope here.
vi.mock("@/components/blog/postActions", () => ({ default: () => null }));
vi.mock("@/components/blog/postComments", () => ({ default: () => null }));
vi.mock("@/components/ui/codeBlock", () => ({ default: () => null }));
vi.mock("@/lib/media/mediaOrigins.mjs", async (orig) => ({ ...(await orig()), mediaOrigins: () => ["https://res.cloudinary.com"] }));

const { default: PostPage } = await import("@/components/blog/postPage");
const { default: FeaturedPost } = await import("@/components/blog/featuredPost");
const { TooltipProvider } = await import("@/components/shadcn/tooltip");

afterEach(cleanup);
const hero = "https://res.cloudinary.com/demo/hero.png";
const author = { id: "usr_a", username: "ann", image: null, posts: 2 };
const post = { id: "pst_a", slug: "hello", title: "Hello", excerpt: "x", tags: ["ai-ml", "database"], cover: null, body: "Just text", publishedAt: "2026-11-01T00:00:00Z", readingMinutes: 3, likeCount: 2, commentCount: 1, author };
const wrap = (ui) => render(
    <QueryClientProvider client={new QueryClient()}>
        <NextIntlClientProvider locale="en" messages={{ blog }}><TooltipProvider>{ui}</TooltipProvider></NextIntlClientProvider>
    </QueryClientProvider>,
);
const heads = (n) => Array.from({ length: n }, (_, i) => ({ id: `h${i}`, depth: 2, text: `Heading ${i}` }));

describe("PostPage", () => {
    it("without a cover renders no img before the body", () => {
        const { container } = wrap(<PostPage post={post} />);
        expect(container.querySelector("img")).toBeNull();
    });
    it("shows a cover that is also the first body image exactly once", () => {
        const { container } = wrap(<PostPage post={{ ...post, cover: hero, body: `![a](${hero})\n\ntext` }} />);
        expect(container.querySelectorAll(`img[src="${hero}"]`)).toHaveLength(1);
        expect(container.querySelector("[data-post-body] img")).toBeNull();
    });
    it("has no contents nav or details with fewer than 2 headings", () => {
        const { container } = wrap(<PostPage post={post} headings={heads(1)} />);
        expect(screen.queryByRole("navigation", { name: blog.page.toc })).toBeNull();
        expect(container.querySelector("details")).toBeNull();
    });
    it("renders related cards as h3 in a grid of 2 columns once the section is 36rem wide", () => {
        wrap(<PostPage post={post} related={[{ ...post, id: "pst_b", slug: "other", title: "Other" }, { ...post, id: "pst_c", slug: "third", title: "Third" }]} />);
        const card = screen.getByRole("heading", { level: 3, name: "Other" });
        expect(card.closest(".grid").className).toContain("@xl:grid-cols-2");
        expect(card.closest("section").className).toContain("@container");
    });
    it("renders a single related post as one compact row, not half a grid", () => {
        wrap(<PostPage post={post} related={[{ ...post, id: "pst_b", slug: "other", title: "Other" }]} />);
        const card = screen.getByRole("heading", { level: 3, name: "Other" });
        expect(card.closest(".grid").className).not.toContain("grid-cols-2");
        expect(card.closest("article").className).not.toContain("sm:p-0");
    });
    it("shows topics by label in their major colours, and the related heading names the first", () => {
        wrap(<PostPage post={post} related={[{ ...post, id: "pst_b", slug: "other", title: "Other" }]} />);
        const chips = screen.getAllByRole("link", { name: "AI/ML" });
        expect(chips.every((chip) => chip.getAttribute("href") === "/blog?tag=ai-ml")).toBe(true);
        expect(chips.some((chip) => chip.className.includes("bg-fuchsia-100") && chip.className.includes("dark:text-fuchsia-300"))).toBe(true);
        expect(screen.getAllByRole("link", { name: "Database" }).length).toBeGreaterThan(0);
        expect(screen.getByRole("heading", { level: 2, name: "More about AI/ML" })).toBeTruthy();
    });
    it("renders the share row once, as ghost icons with labels: copy link, X, Facebook, LinkedIn", () => {
        const { container } = wrap(<PostPage post={post} />);
        for (const name of ["Share on X", "Share on Facebook", "Share on LinkedIn"]) expect(screen.getAllByRole("link", { name })).toHaveLength(1);
        const copy = screen.getAllByRole("button", { name: "Copy link" });
        expect(copy).toHaveLength(1);
        expect(copy[0].dataset.variant).toBe("ghost");
        expect(container.querySelector("aside").contains(copy[0])).toBe(true);
    });
    it("lists the topics after the first, which is already the chip above the title", () => {
        const { container } = wrap(<PostPage post={post} />);
        expect(container.querySelector("header").textContent).toContain("AI/ML");
        expect(container.querySelector("aside").textContent).not.toContain("AI/ML");
        expect(container.querySelector("aside").textContent).toContain("Database");
    });
    it("the rail has no scrollbar of its own and its labels share one style, the contents label included", () => {
        const { container } = wrap(<PostPage post={post} headings={heads(2)} />);
        const aside = container.querySelector("aside");
        expect(aside.className).not.toContain("overflow-y-auto");
        const labels = [...aside.querySelectorAll("h2")].map((h) => h.className);
        expect(labels.length).toBeGreaterThan(2);
        expect(new Set(labels).size).toBe(1);
    });
    it("puts the sticky contents bar and the body in one box, so the bar stops before the comments", () => {
        const { container } = wrap(<PostPage post={post} headings={heads(2)} />);
        const bar = container.querySelector("details").parentElement;
        expect(bar.className).toContain("sticky");
        expect(bar.parentElement.contains(container.querySelector("[data-post-body]"))).toBe(true);
        expect(bar.parentElement.children).toHaveLength(2);
    });
    it("takes the shell frame and puts a calendar icon on the date", () => {
        const { container } = wrap(<PostPage post={post} />);
        expect(container.firstChild.className).toBe("mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 pt-6 pb-10 sm:px-6 lg:pt-10");
        const date = container.querySelector("aside time").parentElement;
        expect(date.querySelector("svg[aria-hidden='true']")).not.toBeNull();
    });
});

describe("FeaturedPost", () => {
    it("links the title, shows the featured label and the author row", () => {
        wrap(<FeaturedPost post={{ ...post, cover: hero }} />);
        expect(screen.getByRole("link", { name: "Hello" }).getAttribute("href")).toBe("/blog/hello");
        const label = screen.getByText(blog.feed.featured);
        expect(label.closest("[data-slot='badge']")).toBeNull();
        expect(label.querySelector("svg[aria-hidden='true']")).not.toBeNull();
        expect(screen.getByRole("link", { name: "ann" }).getAttribute("href")).toBe("/profile/usr_a");
    });
});

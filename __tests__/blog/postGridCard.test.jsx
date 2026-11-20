// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";

vi.mock("@/clients/blog.client", () => ({ blogClient: { getFeedState: vi.fn().mockResolvedValue({ ids: [], counts: {} }) } }));
vi.mock("@/i18n/navigation", () => ({ Link: ({ href, ...p }) => <a href={href} {...p} /> }));

const messages = { blog: { feed: { readTime: "{minutes} min", featured: "Featured", likes: "likes", comments: "comments" }, majors: { frontend: "Frontend" } } };
const { default: PostGridCard } = await import("@/components/blog/postGridCard");

afterEach(cleanup);
const post = { id: "pst_a", slug: "hello", title: "Hello", excerpt: "x", tags: ["frontend"], cover: null, readingMinutes: 3, likeCount: 2, commentCount: 1, author: { id: "usr_a", username: "ann", image: null } };
const show = (p) => render(
    <QueryClientProvider client={new QueryClient()}>
        <NextIntlClientProvider locale="en" messages={messages}><PostGridCard post={{ ...post, ...p }} /></NextIntlClientProvider>
    </QueryClientProvider>,
);

describe("PostGridCard", () => {
    it("without a cover shows the gradient tile with an icon and no text", () => {
        const { container } = show();
        const tile = container.querySelector("[data-cover-tile][aria-hidden='true']");
        expect(tile.classList.contains("from-primary-soft")).toBe(true);
        expect(tile.querySelector("svg")).not.toBeNull();
        expect(tile.textContent).toBe("");
        expect(container.querySelector("img")).toBeNull();
    });
    it("puts the topic eyebrow and read time before the title", () => {
        show();
        const topic = screen.getByRole("link", { name: "Frontend" });
        const title = screen.getByRole("heading", { name: "Hello" });
        expect(topic.compareDocumentPosition(title) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        expect(topic.closest("p").textContent).toContain("3 min");
        expect(topic.closest("[data-slot='badge']")).toBeNull();
        expect(topic.className).toContain("z-10");
    });
    it("is a framed card whose title has no hover underline", () => {
        show();
        const card = screen.getByRole("article");
        expect(card.className).toContain("border");
        expect(card.className).toContain("bg-card");
        expect(card.className).not.toContain("translate");
        expect(screen.getByRole("link", { name: "Hello" }).className).not.toContain("underline");
    });
    it("with a cover renders that img", () => {
        const { container } = show({ cover: "https://x.test/a.png" });
        expect(container.querySelector("img").getAttribute("src")).toBe("https://x.test/a.png");
    });
    it("has no shadow, at rest or on hover", () => {
        show();
        expect(screen.getByRole("article").className).not.toMatch(/shadow/);
    });
    // jsdom has no layout, so the phone layout is checked through its classes.
    it("below sm is a compact row with the cover on the right", () => {
        const { container } = show({ cover: "https://x.test/a.png" });
        const row = container.querySelector("img").parentElement.parentElement;
        expect(row.classList.contains("flex-row-reverse")).toBe(true);
        expect(row.classList.contains("sm:flex-col")).toBe(true);
        const cover = container.querySelector("img").parentElement;
        expect(cover.classList.contains("w-24")).toBe(true);
        expect(cover.classList.contains("max-sm:aspect-[4/3]")).toBe(true);
        expect(cover.classList.contains("sm:w-full")).toBe(true);
        expect(cover.classList.contains("max-sm:hidden")).toBe(false);
        expect(screen.getByRole("heading", { name: "Hello" }).classList.contains("line-clamp-3")).toBe(true);
    });
    it("below sm puts the author row under the text and cover, at the card's full width", () => {
        const { container } = show({ cover: "https://x.test/a.png" });
        const author = screen.getByRole("link", { name: "ann" });
        const row = container.querySelector("img").parentElement.parentElement;
        expect(row.contains(author)).toBe(false);
        expect(author.closest("article")).toBe(screen.getByRole("article"));
    });
    it("compact keeps the row at every width and drops an imageless cover", () => {
        const { container } = render(
            <QueryClientProvider client={new QueryClient()}>
                <NextIntlClientProvider locale="en" messages={messages}><PostGridCard post={post} compact /></NextIntlClientProvider>
            </QueryClientProvider>,
        );
        expect(container.querySelector("[data-cover-tile]")).toBeNull();
        expect(container.innerHTML).not.toMatch(/sm:flex-col|sm:p-0/);
    });
    it("below sm shows no cover box for a post without an image", () => {
        const { container } = show();
        const tile = container.querySelector("[data-cover-tile]");
        expect(tile.classList.contains("max-sm:hidden")).toBe(true);
        // From sm the card keeps its 16:9 tile.
        expect(tile.classList.contains("aspect-video")).toBe(true);
        expect(tile.className).not.toMatch(/(^|\s)hidden/);
    });
    it("links the title and the topic", () => {
        show();
        expect(screen.getByRole("link", { name: "Hello" }).getAttribute("href")).toBe("/blog/hello");
        expect(screen.getByRole("link", { name: "Frontend" }).getAttribute("href")).toBe("/blog?tag=frontend");
    });
});

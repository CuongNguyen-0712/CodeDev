// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";

vi.mock("@/clients/blog.client", () => ({ blogClient: { getFeedState: vi.fn().mockResolvedValue({ ids: [], counts: {} }) } }));
vi.mock("@/i18n/navigation", () => ({ Link: ({ href, ...p }) => <a href={href} {...p} /> }));

const messages = { blog: { feed: { readTime: "{minutes} min", featured: "Featured", likes: "likes", comments: "comments" } } };
const { default: PostGridCard } = await import("@/components/blog/postGridCard");

afterEach(cleanup);
const post = { id: "pst_a", slug: "hello", title: "Hello", excerpt: "x", tags: ["javascript"], cover: null, readingMinutes: 3, likeCount: 2, commentCount: 1, author: { id: "usr_a", username: "ann", image: null } };
const show = (p) => render(
    <QueryClientProvider client={new QueryClient()}>
        <NextIntlClientProvider locale="en" messages={messages}><PostGridCard post={{ ...post, ...p }} /></NextIntlClientProvider>
    </QueryClientProvider>,
);

describe("PostGridCard", () => {
    it("without a cover shows the topic tile and no img", () => {
        const { container } = show();
        expect(container.querySelector("[aria-hidden='true'].bg-primary-soft").textContent).toBe("javascript");
        expect(container.querySelector("img")).toBeNull();
    });
    it("with a cover renders that img", () => {
        const { container } = show({ cover: "https://x.test/a.png" });
        expect(container.querySelector("img").getAttribute("src")).toBe("https://x.test/a.png");
    });
    it("links the title and the chip", () => {
        show();
        expect(screen.getByRole("link", { name: "Hello" }).getAttribute("href")).toBe("/blog/hello");
        expect(screen.getByRole("link", { name: "javascript" }).getAttribute("href")).toBe("/blog?tag=javascript");
    });
});

// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";

let mine = { data: { items: [] }, isPending: false, isError: false };
vi.mock("@tanstack/react-query", () => ({ useQuery: () => mine }));
vi.mock("@/queries/blog.query", () => ({ blogQueries: { mine: () => ({}) } }));
vi.mock("@/mutations/blog.mutation", () => ({ useDeletePost: () => ({ mutate: vi.fn(), isPending: false }) }));
vi.mock("@/contexts/appContext", () => ({ useApp: () => ({ showAlert: vi.fn() }) }));
vi.mock("@/i18n/navigation", () => ({ Link: ({ href, ...p }) => <a href={href} {...p} /> }));

const messages = { blog: { mine: { status: { draft: "Draft" }, updated: "Updated {date}", edit: "Edit", deleteLabel: "Delete {title}" } } };
const { default: MyPosts } = await import("@/components/blog/myPosts");

afterEach(cleanup);
const row = { id: "pst_a", slug: "a", title: "Hello", status: "draft", updatedAt: "2026-01-01T00:00:00Z", cover: null, tags: ["javascript"] };
const show = (p) => {
    mine = { data: { items: [{ ...row, ...p }] }, isPending: false, isError: false };
    return render(<NextIntlClientProvider locale="en" messages={messages}><MyPosts /></NextIntlClientProvider>);
};

describe("MyPosts rows", () => {
    it("without a cover shows the topic tile", () => {
        const { container } = show();
        expect(container.querySelector("[aria-hidden='true'].bg-primary-soft").textContent).toBe("javascript");
        expect(container.querySelector("img")).toBeNull();
    });
    it("sizes the tile for the thumbnail", () => {
        const { container } = show();
        const tile = container.querySelector("[aria-hidden='true'].bg-primary-soft");
        expect(tile.classList.contains("text-xs")).toBe(true);
        expect(tile.classList.contains("text-2xl")).toBe(false);
    });
    it("with a cover shows the img", () => {
        const { container } = show({ cover: "https://x.test/a.png" });
        expect(container.querySelector("img").getAttribute("src")).toBe("https://x.test/a.png");
    });
});

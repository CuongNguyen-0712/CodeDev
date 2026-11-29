// @vitest-environment jsdom
// System dead letters: rows are a list, a row opens the sheet, Retry/Resolve only on open rows.
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TooltipProvider } from "@/components/shadcn/tooltip";

const letter = { id: "dl-1", kind: "mail.send", source: "outbox", ref: "ref-1", attempts: 3, created_at: "2026-11-10T08:00:00Z", resolved_at: null };
const resolved = { ...letter, id: "dl-2", kind: "mail.bounce", resolved_at: "2026-11-11T08:00:00Z" };
const system = {
    health: { status: "healthy", database: { status: "healthy" }, cache: { reachable: true }, storage: { status: "healthy" }, jobs: { status: "healthy" } },
    queue: {}, outbox: { pending: 0, retrying: 0, dead: 0 }, database: { connections: [], tables: [], statements: null }, jobs: [], deadLettersOpen: 1,
};
vi.mock("@/clients/premium.client", () => ({
    adminClient: {
        getSystem: async () => system,
        listDeadLetters: async () => ({ items: [letter, resolved], nextCursor: null }),
        getDeadLetter: async () => ({ ...letter, error: "smtp down", payload: { a: 1 } }),
    },
}));
vi.mock("next/navigation", () => ({
    useRouter: () => ({ replace: vi.fn() }),
    usePathname: () => "/admin/system",
    useSearchParams: () => new URLSearchParams(""),
}));
vi.mock("@/contexts/appContext", () => ({ useApp: () => ({ showAlert: vi.fn() }) }));
vi.mock("@/components/admin/adminContext", () => ({ useAdmin: () => ({ can: () => true }) }));
vi.mock("@/components/admin/runs/runList", () => ({ QueueStrip: () => null }));

const { default: SystemPage } = await import("@/components/admin/system/systemPage");

afterEach(cleanup);
const mount = () => render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><TooltipProvider><SystemPage /></TooltipProvider></QueryClientProvider>
);

describe("System dead letters", () => {
    it("renders rows as a list and opens the sheet", async () => {
        mount();
        const button = await screen.findByRole("button", { name: "Open dead letter mail.send" });
        expect(within(button.closest("ul")).getAllByRole("listitem")).toHaveLength(2);
        fireEvent.click(button);
        expect(await screen.findByText("smtp down")).toBeTruthy();
    });

    it("offers Retry and Resolve only on the open row", async () => {
        mount();
        await screen.findByRole("button", { name: "Open dead letter mail.bounce" });
        expect(screen.getAllByRole("button", { name: /^Retry / })).toHaveLength(1);
        expect(screen.getByRole("button", { name: "Resolve mail.send" })).toBeTruthy();
        expect(screen.queryByRole("button", { name: "Resolve mail.bounce" })).toBeNull();
    });
});

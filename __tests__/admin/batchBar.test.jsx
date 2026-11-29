// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TooltipProvider } from "@/components/shadcn/tooltip";
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";

const showAlert = vi.fn();
const message = (id, name) => ({
    messageId: id, sender: { username: name }, firstReportedAt: "2026-11-01T00:00:00Z", conversationKind: "team",
    reports: 1, body: `body ${name}`, attachments: [], reasons: ["spam"],
});
const adminClient = {
    listChatReports: vi.fn(async () => ({ items: [message("m1", "ann"), message("m2", "bob"), message("m3", "cy")], nextCursor: null })),
    bulkChatReports: vi.fn(),
};
vi.mock("@/clients/premium.client", () => ({ adminClient }));
vi.mock("next/navigation", () => ({
    useRouter: () => ({ replace: vi.fn() }),
    usePathname: () => "/admin/chat-reports",
    useSearchParams: () => new URLSearchParams(globalThis.__qs || ""),
}));
vi.mock("@/contexts/appContext", () => ({ useApp: () => ({ showAlert }) }));

const { default: ChatReports } = await import("@/components/admin/chat/chatReports");
const { useSelection } = await import("@/components/admin/ui/batchBar");

afterEach(() => { cleanup(); vi.clearAllMocks(); });

const mount = () => render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><TooltipProvider><ChatReports /></TooltipProvider></QueryClientProvider>
);

describe("batch bar", () => {
    it("dismisses two selected rows in one call and keeps the failed one selected", async () => {
        adminClient.bulkChatReports.mockResolvedValue({ results: [{ id: "m1", result: "ok" }, { id: "m2", result: "failed", error: "x" }] });
        mount();
        fireEvent.click(await screen.findByRole("checkbox", { name: "Select the message from ann" }));
        fireEvent.click(screen.getByRole("checkbox", { name: "Select the message from bob" }));
        expect(screen.getByText("2 selected")).toBeTruthy();

        const bar = screen.getByRole("region", { name: "Selection" });
        fireEvent.click(Array.from(bar.querySelectorAll("button")).find((b) => b.textContent === "Dismiss"));
        fireEvent.change(await screen.findByLabelText("Reason"), { target: { value: "not a violation" } });
        fireEvent.click(screen.getAllByRole("button", { name: "Dismiss" }).at(-1));

        await waitFor(() => expect(adminClient.bulkChatReports).toHaveBeenCalledTimes(1));
        expect(adminClient.bulkChatReports.mock.calls[0][0]).toEqual({ ids: ["m1", "m2"], action: "dismiss", reason: "not a violation" });
        await waitFor(() => expect(showAlert).toHaveBeenCalledWith(409, "1 done, 0 skipped, 1 failed"));
        await waitFor(() => expect(screen.getByText("1 selected")).toBeTruthy());
        expect(screen.getByRole("checkbox", { name: "Select the message from bob" }).getAttribute("aria-checked")).toBe("true");
        expect(screen.getByRole("checkbox", { name: "Select the message from ann" }).getAttribute("aria-checked")).toBe("false");
    });

    it("selects all on the page", async () => {
        mount();
        fireEvent.click(await screen.findByRole("checkbox", { name: "Select all on this page" }));
        expect(screen.getByText("3 selected")).toBeTruthy();
    });
});

describe("useSelection", () => {
    it("starts empty when coming back to an earlier tab", () => {
        const { result, rerender } = renderHook(({ key }) => useSelection(key, ["a", "b"]), { initialProps: { key: "A" } });
        act(() => result.current.toggle("a"));
        expect([...result.current.selected]).toEqual(["a"]);
        rerender({ key: "B" });
        expect(result.current.selected.size).toBe(0);
        rerender({ key: "A" });
        expect(result.current.selected.size).toBe(0);
    });

    it("ignores selected ids that are no longer listed", () => {
        const { result, rerender } = renderHook(({ ids }) => useSelection("A", ids), { initialProps: { ids: ["a", "b"] } });
        act(() => { result.current.toggle("a"); });
        act(() => { result.current.toggle("b"); });
        rerender({ ids: ["b"] });
        expect([...result.current.selected]).toEqual(["b"]);
    });
});

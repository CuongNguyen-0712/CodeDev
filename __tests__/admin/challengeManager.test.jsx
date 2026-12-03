// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { TooltipProvider } from "@/components/shadcn/tooltip";

const showAlert = vi.fn();
const challenge = (id, title) => ({ id, title, course_title: "Angular", lesson_title: "Intro", type: "coding", difficulty: "easy", status: "open", is_published: true, points: 10 });
const adminClient = {
    getChallenges: vi.fn(async () => ({ items: [challenge("c1", "Sum two"), challenge("c2", "Reverse")], nextCursor: null })),
    getChallengeTests: vi.fn(async () => [{ id: "t1", name: "case one", hidden: true, score: 1, input: "1 2", expected: "3" }]),
    updateChallenge: vi.fn(async () => ({})),
};
vi.mock("@/clients/premium.client", () => ({ adminClient }));
vi.mock("@/contexts/appContext", () => ({ useApp: () => ({ showAlert }) }));
vi.mock("@/components/admin/adminContext", () => ({ useAdmin: () => ({ can: () => true }) }));

const { default: ChallengeManager } = await import("@/components/admin/challenges/challengeManager");

afterEach(() => { cleanup(); vi.clearAllMocks(); });

const mount = () => render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><TooltipProvider><ChallengeManager onSearch={() => {}} q="" /></TooltipProvider></QueryClientProvider>
);

describe("ChallengeManager list", () => {
    it("renders rows in a table with a header", async () => {
        mount();
        expect(await screen.findByText("Sum two")).toBeTruthy();
        expect(screen.getAllByRole("columnheader").map((cell) => cell.textContent)).toEqual(expect.arrayContaining(["Challenge", "Status"]));
        expect(screen.getAllByRole("row")).toHaveLength(3);
    });

    it("Edit opens the dialog and sends the reason", async () => {
        mount();
        fireEvent.click(await screen.findByRole("button", { name: "Edit Sum two" }));
        fireEvent.change(await screen.findByLabelText("Points"), { target: { value: "25" } });
        fireEvent.change(screen.getByLabelText("Reason"), { target: { value: "rebalanced rewards" } });
        fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
        await waitFor(() => expect(adminClient.updateChallenge).toHaveBeenCalledTimes(1));
        expect(JSON.stringify(adminClient.updateChallenge.mock.calls[0])).toContain("rebalanced rewards");
        expect(JSON.stringify(adminClient.updateChallenge.mock.calls[0])).toContain("25");
    });

    it("Test cases opens the sheet", async () => {
        mount();
        fireEvent.click(await screen.findByRole("button", { name: "Test cases (audited) Sum two" }));
        expect(await screen.findByText("case one")).toBeTruthy();
        expect(adminClient.getChallengeTests).toHaveBeenCalledWith("c1");
    });
});

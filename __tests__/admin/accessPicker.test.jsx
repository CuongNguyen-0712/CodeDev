// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

const state = { users: { data: [], isPending: false, isFetching: false, isError: false, refetch: vi.fn() } };
vi.mock("@tanstack/react-query", () => ({ useQuery: () => state.users }));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams() }));
vi.mock("next-intl", () => ({ useTranslations: () => (key) => key }));
vi.mock("@/queries/premium.query", () => ({ adminQueries: { users: (query) => ({ queryKey: ["users", query] }) } }));
vi.mock("@/components/admin/adminContext", () => ({ useAdmin: () => ({ can: () => true }) }));
vi.mock("@/contexts/appContext", () => ({ useApp: () => ({ showAlert: vi.fn() }) }));
const mutation = () => ({ mutate: vi.fn(), isPending: false });
vi.mock("@/mutations/premium.mutation", () => ({
    useAdminAdjustPoints: mutation, useAdminAdjustExperience: mutation, newIdempotencyKey: () => "key-12345678",
}));

const { default: AccessAdmin } = await import("@/components/admin/accessAdmin");

afterEach(cleanup);

const search = (value) => fireEvent.change(screen.getByLabelText("Username, email or user id"), { target: { value } });

describe("Access user picker", () => {
    it("shows username and masked email, never the raw id, in rows and header", async () => {
        state.users = { ...state.users, isError: false, data: [{ id: "pub_abc123xyz", username: "minh", email: "m***@x.com", level: 2, points: 5 }] };
        render(<AccessAdmin />);
        search("minh");
        fireEvent.click(await screen.findByRole("button", { name: /minh/ }));
        expect(screen.getAllByText("m***@x.com").length).toBeGreaterThan(0);
        expect(document.body.textContent).not.toContain("pub_abc123xyz");
    });

    it("shows the shared error line with Retry when the load fails", async () => {
        state.users = { ...state.users, data: undefined, isError: true };
        render(<AccessAdmin />);
        search("minh");
        expect(await screen.findByText(/Couldn't load the matching users\./)).toBeTruthy();
        fireEvent.click(screen.getByRole("button", { name: "Retry" }));
        expect(state.users.refetch).toHaveBeenCalled();
    });
});

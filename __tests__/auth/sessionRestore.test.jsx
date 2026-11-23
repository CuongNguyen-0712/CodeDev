// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { SessionWatcher } from "@/components/auth/sessionWatcher";
import { AuthRecoveryDialog } from "@/components/auth/authRecoveryDialog";
import { leaveSignedOut } from "@/lib/authNavigation";

const queryClient = {};
vi.mock("@tanstack/react-query", () => ({ useQueryClient: () => queryClient }));
vi.mock("@/contexts/appContext", () => ({ useApp: () => ({ showAlert: () => {} }) }));
vi.mock("next-auth/react", () => ({ useSession: () => ({ data: { user: { sessionId: "s1" } }, status: "authenticated" }) }));
vi.mock("@/lib/authNavigation", () => ({ leaveSignedOut: vi.fn(), takeAuthNotice: () => null, LANDING_PATH: "/" }));

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

it("keeps restored content covered until a transient outage clears", async () => {
    HTMLDialogElement.prototype.showModal = function () { this.open = true; };
    HTMLDialogElement.prototype.close = function () { this.open = false; };
    const fetch = vi.fn()
        .mockResolvedValueOnce(new Response(null, { status: 503 }))
        .mockResolvedValueOnce(Response.json({ sessionId: "s1", accessExpiresAt: 1, recoveryWindowMs: 120000 }));
    vi.stubGlobal("fetch", fetch);
    render(<><AuthRecoveryDialog /><SessionWatcher /></>);
    await act(async () => window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
    expect(screen.getByRole("dialog").open).toBe(true);
    expect(leaveSignedOut).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText("Retry"));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(leaveSignedOut).not.toHaveBeenCalled();
});

it("only follows logout storage events for the session displayed in this tab", async () => {
    leaveSignedOut.mockClear();
    render(<SessionWatcher />);
    function deliver(sessionId) {
        window.dispatchEvent(new StorageEvent("storage", { key: "cd:logout", newValue: JSON.stringify({ type: "logged-out", sessionId }) }));
    }
    await act(async () => deliver("old"));
    expect(leaveSignedOut).not.toHaveBeenCalled();
    await act(async () => { deliver("s1"); deliver("s1"); });
    expect(leaveSignedOut).toHaveBeenCalledTimes(1);
});

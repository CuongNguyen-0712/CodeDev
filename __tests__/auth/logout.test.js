import { describe, expect, it, vi } from "vitest";
import { sessionDb } from "@/db/session.db";
import { authService } from "@/services/auth.service";
import { dispatchAuthOutbox } from "@/services/authOutbox.service";
import { logoutState, resetLogout, startLogout } from "@/lib/logoutState";

vi.mock("@/db/session.db", () => ({ sessionDb: { revokeSessions: vi.fn() } }));
vi.mock("@/services/authOutbox.service", () => ({ ensureAuthOutboxWorker: vi.fn(), dispatchAuthOutbox: vi.fn() }));

describe("logout", () => {
    it("waits for revocation and defers outbox delivery until after the response", async () => {
        let commit;
        sessionDb.revokeSessions.mockReturnValueOnce(new Promise(resolve => { commit = resolve; }));
        const after = vi.fn();
        const result = authService.logout({ userId: "user", sessionId: "session" }, after);
        expect(after).not.toHaveBeenCalled();
        commit({ sessionIds: ["session"], outboxId: "event" });
        expect(await result).toBe(true);
        expect(dispatchAuthOutbox).not.toHaveBeenCalled();
        await after.mock.calls[0][0]();
        expect(dispatchAuthOutbox).toHaveBeenCalledWith(["event"]);
    });

    it("stores the cause of a client-forced sign-out and keeps a plain logout untagged", async () => {
        sessionDb.revokeSessions.mockResolvedValue({ sessionIds: ["session"], outboxId: null });
        await authService.logout({ userId: "user", sessionId: "session", detail: "REFRESH_RECOVERY_EXPIRED" });
        expect(sessionDb.revokeSessions).toHaveBeenLastCalledWith(expect.objectContaining({ reason: "logout", detail: "REFRESH_RECOVERY_EXPIRED" }));
        await authService.logout({ userId: "user", sessionId: "session" });
        expect(sessionDb.revokeSessions).toHaveBeenLastCalledWith(expect.objectContaining({ reason: "logout", detail: null }));
    });

    it("shares one attempt and keeps a retry bound to its original session", async () => {
        resetLogout();
        const revoke = vi.fn().mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce();
        const first = startLogout("session", revoke);
        expect(startLogout("session", revoke)).toBe(first);
        await expect(first).rejects.toThrow("offline");
        expect(logoutState()).toMatchObject({ phase: "unconfirmed", sessionId: "session" });
        await logoutState().retry();
        expect(revoke).toHaveBeenCalledTimes(2);
        resetLogout();
    });
});

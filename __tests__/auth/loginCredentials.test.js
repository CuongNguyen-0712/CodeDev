// authService.login: unknown usernames and password-less credentials rows fail like a wrong password (audit L1, L2).
import { beforeEach, describe, expect, it, vi } from "vitest";
import bcrypt from "bcryptjs";

const userDb = { login: vi.fn(), getPermissions: vi.fn(), getVerifyLockAt: vi.fn() };
vi.mock("@/db/user.db", () => ({ userDb }));
vi.mock("@/db/session.db", () => ({ sessionDb: {} }));
vi.mock("@/lib/cache", () => ({ redis: { get: vi.fn(), set: vi.fn() } }));
vi.mock("@/services/authOutbox.service", () => ({ dispatchAuthOutbox: vi.fn(), ensureAuthOutboxWorker: vi.fn() }));

const { authService } = await import("@/services/auth.service");
const { ApiError } = await import("@/lib/error/apiError");

const WRONG = { status: 401, message: "Invalid credentials, try again" };

describe("authService.login", () => {
    beforeEach(() => {
        vi.restoreAllMocks();
        userDb.login.mockReset();
    });

    it("an unknown username still runs one bcrypt.compare, then fails like a wrong password", async () => {
        const compare = vi.spyOn(bcrypt, "compare");
        userDb.login.mockResolvedValue({ rowCount: 0, rows: [] });

        const error = await authService.login({ username: "nobody", password: "password-1" }).catch((e) => e);

        expect(error).toBeInstanceOf(ApiError);
        expect(error).toMatchObject(WRONG);
        expect(compare).toHaveBeenCalledTimes(1);
        // Same cost as the stored hashes (all cost 10 today), so an unknown user takes as long as a wrong password.
        expect(bcrypt.getRounds(compare.mock.calls[0][1])).toBe(10);
    });

    it("a credentials row with a NULL password hash fails like a wrong password (401, so the lock counts it)", async () => {
        const compare = vi.spyOn(bcrypt, "compare");
        userDb.login.mockResolvedValue({ rowCount: 1, rows: [{ id: "u1", username: "a", password: null }] });

        const error = await authService.login({ username: "a", password: "password-1" }).catch((e) => e);

        expect(error).toBeInstanceOf(ApiError);
        expect(error).toMatchObject(WRONG);
        expect(compare).toHaveBeenCalledTimes(1);
        expect(userDb.getPermissions).not.toHaveBeenCalled();
    });

    it("a password over 72 bytes still reaches compare and signs in (bcrypt reads the first 72)", async () => {
        const password = "é".repeat(50); // 100 UTF-8 bytes
        const compare = vi.spyOn(bcrypt, "compare");
        userDb.login.mockResolvedValue({ rowCount: 1, rows: [{ id: "u1", username: "a", password: await bcrypt.hash(password, 4) }] });
        userDb.getPermissions.mockResolvedValue({ rowCount: 0, rows: [] });

        // Past the password check, the next step refuses for lack of permissions: 403, not 401.
        await expect(authService.login({ username: "a", password })).rejects.toMatchObject({ status: 403 });
        expect(compare).toHaveBeenCalledWith(password, expect.any(String));
    });

    it("a wrong password is the same error", async () => {
        const hash = await bcrypt.hash("right-password", 4);
        userDb.login.mockResolvedValue({ rowCount: 1, rows: [{ id: "u1", username: "a", password: hash }] });

        await expect(authService.login({ username: "a", password: "wrong-password" })).rejects.toMatchObject(WRONG);
    });
});

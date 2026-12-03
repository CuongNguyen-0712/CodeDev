// Credentials authorize(): the 72-byte cap applies where a password is set, never at sign-in (audit L3).
import { describe, expect, it, vi } from "vitest";

const authService = { login: vi.fn() };
vi.mock("@/services/auth.service", () => ({ authService }));
vi.mock("@/services/accountLink.service", () => ({ accountLinkService: {} }));
vi.mock("next/headers", () => ({ headers: vi.fn(async () => new Headers()), cookies: vi.fn(async () => ({})) }));

const { authOptions } = await import("@/app/api/auth/[...nextauth]/route");
const { authorize } = authOptions.providers.find((p) => p.id === "credentials").options;

describe("credentials authorize", () => {
    it("still signs in with a password over 72 bytes (accounts created before the cap keep working)", async () => {
        const password = "é".repeat(50); // 100 UTF-8 bytes
        authService.login.mockResolvedValue({ id: "u1" });
        await expect(authorize({ username: "user", password }, { headers: {} })).resolves.toEqual({ id: "u1" });
        expect(authService.login).toHaveBeenCalledWith(expect.objectContaining({ username: "user", password }));
    });

    it.each([
        ["username", "u".repeat(256), "pw"],
        ["password", "user", "p".repeat(1025)],
    ])("refuses an oversized %s like wrong credentials, before any lock or DB call", async (_, username, password) => {
        authService.login.mockClear();
        await expect(authorize({ username, password }, { headers: {} })).rejects.toThrow("INVALID_CREDENTIALS");
        expect(authService.login).not.toHaveBeenCalled();
    });
});

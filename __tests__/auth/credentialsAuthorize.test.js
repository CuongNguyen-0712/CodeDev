// Credentials authorize(): a password bcrypt would truncate (over 72 bytes) is refused before any lookup (audit L3).
import { describe, expect, it, vi } from "vitest";

const authService = { login: vi.fn() };
vi.mock("@/services/auth.service", () => ({ authService }));
vi.mock("@/services/accountLink.service", () => ({ accountLinkService: {} }));
vi.mock("next/headers", () => ({ headers: vi.fn(async () => new Headers()), cookies: vi.fn(async () => ({})) }));

const { authOptions } = await import("@/app/api/auth/[...nextauth]/route");
const { authorize } = authOptions.providers.find((p) => p.id === "credentials").options;

describe("credentials authorize", () => {
    it("refuses a password over 72 UTF-8 bytes without calling login", async () => {
        await expect(authorize({ username: "user", password: "é".repeat(37) }, { headers: {} })).rejects.toThrow("INVALID_CREDENTIALS");
        expect(authService.login).not.toHaveBeenCalled();
    });
});

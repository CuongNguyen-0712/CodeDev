// Password and username limits (audit L3): bcrypt reads only the first 72 bytes, so longer passwords are refused
// wherever one is set or checked, and new hashes use cost 12.
import { beforeEach, describe, expect, it, vi } from "vitest";
import bcrypt from "bcryptjs";

const userDb = { signUp: vi.fn() };
const emailTokenDb = { confirmLink: vi.fn() };
vi.mock("@/db/user.db", () => ({ userDb }));
vi.mock("@/db/commerce.db", () => ({ commerceDb: {} }));
vi.mock("@/db/emailToken.db", () => ({ emailTokenDb }));
vi.mock("@/db/accountPurge.db", () => ({ accountPurgeDb: {} }));
vi.mock("@/services/challenge.service", () => ({ challengeService: {} }));
vi.mock("@/services/auth.service", () => ({ authService: {} }));
vi.mock("@/services/authOutbox.service", () => ({ dispatchAuthOutbox: vi.fn() }));
vi.mock("@/services/chatJobs.service", () => ({ queueAttachmentDelete: vi.fn() }));
vi.mock("@/lib/pusher", () => ({ publishToUser: vi.fn() }));
vi.mock("@/lib/mail", () => ({ sendMail: vi.fn() }));

const { SignInSchema, SignUpSchema, SignUpStep2Schema, passwordTooLong } = await import("@/lib/definition");
const { userService } = await import("@/services/user.service");
const { accountLinkService } = await import("@/services/accountLink.service");

const LONG = "é".repeat(37); // 37 characters, 74 UTF-8 bytes
const MAX = "a".repeat(72);
const signUp = (over) => ({ surname: "A", name: "B", email: "a@b.co", username: "user", password: "password-1", re_password: "password-1", ...over });
const messages = (result) => result.error?.issues.map((i) => i.message) ?? [];

describe("password byte limit", () => {
    it("counts UTF-8 bytes, not characters", () => {
        expect(passwordTooLong(MAX)).toBe(false);
        expect(passwordTooLong(`${MAX}a`)).toBe(true);
        expect(passwordTooLong(LONG)).toBe(true);
    });

    it("sign-in accepts a password over 72 bytes: accounts created before the cap must still sign in", () => {
        expect(SignInSchema.safeParse({ username: "user", password: "é".repeat(50) }).success).toBe(true);
    });

    it("sign-up and sign-up step 2 refuse a password over 72 bytes", () => {
        expect(messages(SignUpSchema.safeParse(signUp({ password: LONG, re_password: LONG })))).toContain("validation.passwordMax");
        expect(messages(SignUpStep2Schema.safeParse({ username: "user", password: LONG, re_password: LONG }))).toContain("validation.passwordMax");
        expect(SignUpSchema.safeParse(signUp({ password: MAX, re_password: MAX })).success).toBe(true);
    });

    it("usernames are capped at the identity.users.username column (varchar 255)", () => {
        const long = "u".repeat(256);
        expect(messages(SignInSchema.safeParse({ username: long, password: "password-1" }))).toContain("validation.usernameMax");
        expect(messages(SignUpSchema.safeParse(signUp({ username: long })))).toContain("validation.usernameMax");
        expect(messages(SignUpStep2Schema.safeParse({ username: long, password: "password-1", re_password: "password-1" }))).toContain("validation.usernameMax");
        expect(SignUpSchema.safeParse(signUp({ username: "u".repeat(255) })).success).toBe(true);
    });

    it("confirmLink refuses a new password over 72 bytes before hashing", async () => {
        const hash = vi.spyOn(bcrypt, "hash");
        expect(await accountLinkService.confirmLink("a".repeat(80), LONG)).toEqual({ status: "weak_password" });
        expect(hash).not.toHaveBeenCalled();
    });
});

describe("bcrypt cost 12 for new hashes", () => {
    beforeEach(() => vi.restoreAllMocks());

    it("sign-up", async () => {
        userDb.signUp.mockResolvedValue({ rows: [{ id: "u1" }] });
        await userService.signUp(signUp());
        expect(bcrypt.getRounds(userDb.signUp.mock.calls[0][0].password)).toBe(12);
    });

    it("confirmLink with a new password", async () => {
        emailTokenDb.confirmLink.mockResolvedValue({ status: "expired" });
        await accountLinkService.confirmLink("a".repeat(80), "password-1");
        expect(bcrypt.getRounds(emailTokenDb.confirmLink.mock.calls[0][0].passwordHash)).toBe(12);
    });
});

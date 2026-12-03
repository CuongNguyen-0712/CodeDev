// updateUserProfileAction parses its fields with a strict zod schema with a max length on every string (audit L6).
import { beforeEach, describe, expect, it, vi } from "vitest";

const userService = { updateProfile: vi.fn() };
const userDb = { emailOwnedByOther: vi.fn() };
const emailVerificationService = { request: vi.fn() };
const accountLinkService = { confirmIdentity: vi.fn() };
const rateLimiters = { emailVerify: { check: vi.fn(async () => ({ success: true })) }, profile: {} };
vi.mock("@/services/accountLink.service", () => ({ accountLinkService }));
vi.mock("@/lib/rateLimit", () => ({ rateLimiters, RateLimiter: { getClientIp: () => "1.2.3.4" } }));
vi.mock("@/lib/session", () => ({ getRequestMeta: async () => ({ headers: new Headers() }) }));
vi.mock("@/services/profile.service", () => ({ profileService: {} }));
vi.mock("@/services/notification.service", () => ({ notificationService: {} }));
vi.mock("@/services/media.service", () => ({ mediaService: {} }));
vi.mock("@/services/user.service", () => ({ userService }));
vi.mock("@/db/user.db", () => ({ userDb }));
vi.mock("@/services/emailVerification.service", () => ({ emailVerificationService }));
vi.mock("@/lib/serverAction", () => ({
    runAction: async (handler) => {
        try {
            return { success: true, data: await handler({ userId: "u1", session: { user: { id: "u1", username: "alice", sessionId: "s1" } } }) };
        } catch (error) {
            return { success: false, status: error.status, message: error.message, code: error.errorCode };
        }
    },
}));

const { updateUserProfileAction } = await import("@/actions/user.actions");

describe("updateUserProfileAction input", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        userService.updateProfile.mockResolvedValue(true);
        userDb.emailOwnedByOther.mockResolvedValue(false);
        accountLinkService.confirmIdentity.mockResolvedValue(undefined);
    });

    it.each([
        ["an unknown key", { name: "A", image: "https://evil.example/x.png" }],
        ["a non-string field", { name: { $ne: 1 } }],
        ["an email over 254 characters", { email: `${"a".repeat(250)}@b.co` }],
        ["a name over 30 characters", { name: "n".repeat(31) }],
        ["a nickname over 30 characters", { nickname: "n".repeat(31) }],
        ["a surname over 30 characters", { surname: "n".repeat(31) }],
        ["a phone over 10 characters", { phone: "1".repeat(11) }],
        ["a bio over 2000 characters", { bio: "b".repeat(2001) }],
    ])("refuses %s before any write", async (_, data) => {
        expect(await updateUserProfileAction(data)).toMatchObject({ success: false, status: 422 });
        expect(userService.updateProfile).not.toHaveBeenCalled();
    });

    it("passes valid fields through, email trimmed and lower-cased", async () => {
        const result = await updateUserProfileAction({ name: "An", email: "  New@Mail.CO ", currentPassword: "pw" });
        expect(result.success).toBe(true);
        expect(userService.updateProfile).toHaveBeenCalledWith(expect.objectContaining({ userId: "u1", name: "An", email: "new@mail.co" }));
        expect(emailVerificationService.request).toHaveBeenCalledWith("u1");
    });

    it("an email change checks the current password first, as sign-in does (audit L6)", async () => {
        await updateUserProfileAction({ email: "new@mail.co", currentPassword: "pw" });
        expect(accountLinkService.confirmIdentity).toHaveBeenCalledWith({
            userId: "u1", username: "alice", sessionId: "s1", password: "pw", ip: "1.2.3.4", action: "account.email_change",
        });
    });

    it("a failed check stops the change before the in-use lookup, the mail budget or any write", async () => {
        const wrong = Object.assign(new Error("Invalid credentials, try again"), { status: 403, errorCode: "INVALID_CREDENTIALS" });
        accountLinkService.confirmIdentity.mockRejectedValue(wrong);
        expect(await updateUserProfileAction({ email: "new@mail.co", currentPassword: "bad" }))
            .toMatchObject({ success: false, status: 403, code: "INVALID_CREDENTIALS" });
        expect(userDb.emailOwnedByOther).not.toHaveBeenCalled();
        expect(rateLimiters.emailVerify.check).not.toHaveBeenCalled();
        expect(userService.updateProfile).not.toHaveBeenCalled();
    });

    it("other fields need no password", async () => {
        expect((await updateUserProfileAction({ name: "An" })).success).toBe(true);
        expect(accountLinkService.confirmIdentity).not.toHaveBeenCalled();
    });

    it("refuses a password over 1024 characters", async () => {
        expect(await updateUserProfileAction({ email: "new@mail.co", currentPassword: "x".repeat(1025) })).toMatchObject({ status: 422 });
    });
});

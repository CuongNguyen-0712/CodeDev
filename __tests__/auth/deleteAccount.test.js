import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * accountLinkService.deleteAccount (audit B5-1): the owner re-enters the password, counted like a sign-in
 * (same lock, same error); a password-less (OAuth only) account needs a sign-in within the last 10 minutes.
 */
const userDb = { listSignInMethods: vi.fn(), publicIdByEmail: vi.fn() };
const emailTokenDb = { enqueue: vi.fn(async () => "42") };
const sessionDb = { signedInAt: vi.fn() };
const accountPurgeDb = { anonymizeUser: vi.fn() };
const authService = { checkPassword: vi.fn() };
const guard = () => ({ status: vi.fn(async () => ({ locked: false, retryAfter: 0 })), fail: vi.fn(async () => 1), reset: vi.fn(async () => {}) });
const failureGuards = { loginIp: guard(), login: guard() };
const dispatchAuthOutbox = vi.fn(async () => {});

vi.mock("@/db/user.db", () => ({ userDb }));
vi.mock("@/db/session.db", () => ({ sessionDb }));
vi.mock("@/db/accountPurge.db", () => ({ accountPurgeDb }));
vi.mock("@/db/emailToken.db", () => ({ emailTokenDb }));
vi.mock("@/services/auth.service", () => ({ authService }));
vi.mock("@/services/authOutbox.service", () => ({ dispatchAuthOutbox }));
const signupNotice = { check: vi.fn(async () => ({ success: true })) };
vi.mock("@/lib/rateLimit", () => ({ failureGuards, rateLimiters: { signupNotice } }));
vi.mock("@/lib/cacheKeys", () => ({ invalidateUserCache: vi.fn(async () => {}) }));
vi.mock("@/lib/mail", () => ({ sendMail: vi.fn() }));

const { accountLinkService } = await import("@/services/accountLink.service");

const base = { userId: "u1", username: "alice", sessionId: "s1", ip: "1.2.3.4" };
const withPassword = [{ provider: "credentials", has_password: true }];
const oauthOnly = [{ provider: "google", has_password: false }];

describe("accountLinkService.deleteAccount", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        failureGuards.loginIp.status.mockResolvedValue({ locked: false, retryAfter: 0 });
        failureGuards.login.status.mockResolvedValue({ locked: false, retryAfter: 0 });
        accountPurgeDb.anonymizeUser.mockResolvedValue({ status: "deleted", outboxIds: ["7", "8", "9"], chatFiles: [{ storageKey: "k" }] });
    });

    it("a wrong password is the sign-in error and counts against the same locks; nothing is deleted", async () => {
        userDb.listSignInMethods.mockResolvedValue(withPassword);
        authService.checkPassword.mockResolvedValue(null);

        await expect(accountLinkService.deleteAccount({ ...base, password: "wrong" }))
            .rejects.toMatchObject({ status: 403, errorCode: "INVALID_CREDENTIALS", message: "Invalid credentials, try again" });
        expect(authService.checkPassword).toHaveBeenCalledWith({ username: "alice", password: "wrong" });
        expect(failureGuards.loginIp.fail).toHaveBeenCalledWith("alice|1.2.3.4");
        expect(failureGuards.login.fail).toHaveBeenCalledWith("alice");
        expect(accountPurgeDb.anonymizeUser).not.toHaveBeenCalled();
    });

    it("a locked username/IP pair is refused before any password check", async () => {
        userDb.listSignInMethods.mockResolvedValue(withPassword);
        failureGuards.login.status.mockResolvedValue({ locked: true, retryAfter: 60 });

        await expect(accountLinkService.deleteAccount({ ...base, password: "right" })).rejects.toMatchObject({ status: 429, errorCode: "RATE_LIMITED" });
        expect(authService.checkPassword).not.toHaveBeenCalled();
        expect(accountPurgeDb.anonymizeUser).not.toHaveBeenCalled();
    });

    it("an empty or oversized password fails like a wrong one without a compare", async () => {
        userDb.listSignInMethods.mockResolvedValue(withPassword);
        for (const password of [undefined, "", "x".repeat(1025)]) {
            await expect(accountLinkService.deleteAccount({ ...base, password })).rejects.toMatchObject({ status: 403, errorCode: "INVALID_CREDENTIALS" });
        }
        expect(authService.checkPassword).not.toHaveBeenCalled();
    });

    it("the right password deletes, clears the pair's counter and dispatches the outbox (sessions, storage, chat files)", async () => {
        userDb.listSignInMethods.mockResolvedValue(withPassword);
        authService.checkPassword.mockResolvedValue({ id: "u1" });

        await accountLinkService.deleteAccount({ ...base, password: "right" });
        expect(accountPurgeDb.anonymizeUser).toHaveBeenCalledWith({ userPublicId: "u1" });
        expect(failureGuards.loginIp.reset).toHaveBeenCalledWith("alice|1.2.3.4");
        expect(dispatchAuthOutbox).toHaveBeenCalledWith(["7", "8", "9"]);
    });

    it("a password that belongs to another account (checkPassword returns someone else) is wrong", async () => {
        userDb.listSignInMethods.mockResolvedValue(withPassword);
        authService.checkPassword.mockResolvedValue({ id: "other" });
        await expect(accountLinkService.deleteAccount({ ...base, password: "x" })).rejects.toMatchObject({ errorCode: "INVALID_CREDENTIALS" });
        expect(accountPurgeDb.anonymizeUser).not.toHaveBeenCalled();
    });

    it("an OAuth-only account needs a sign-in within the last 10 minutes", async () => {
        userDb.listSignInMethods.mockResolvedValue(oauthOnly);
        sessionDb.signedInAt.mockResolvedValue(new Date(Date.now() - 11 * 60_000));
        await expect(accountLinkService.deleteAccount(base)).rejects.toMatchObject({ status: 403, errorCode: "RECENT_SIGN_IN_REQUIRED" });
        expect(sessionDb.signedInAt).toHaveBeenCalledWith({ sessionId: "s1", userPublicId: "u1" });
        expect(accountPurgeDb.anonymizeUser).not.toHaveBeenCalled();

        sessionDb.signedInAt.mockResolvedValue(new Date(Date.now() - 2 * 60_000));
        await accountLinkService.deleteAccount(base);
        expect(authService.checkPassword).not.toHaveBeenCalled();
        expect(accountPurgeDb.anonymizeUser).toHaveBeenCalledWith({ userPublicId: "u1" });
    });

    it("the last active super admin is a 409 LAST_SUPER_ADMIN", async () => {
        userDb.listSignInMethods.mockResolvedValue(oauthOnly);
        sessionDb.signedInAt.mockResolvedValue(new Date());
        accountPurgeDb.anonymizeUser.mockResolvedValue({ status: "blocked" });
        await expect(accountLinkService.deleteAccount(base)).rejects.toMatchObject({ status: 409, errorCode: "LAST_SUPER_ADMIN" });
        expect(dispatchAuthOutbox).not.toHaveBeenCalled();
    });

    it("an account deleted meanwhile is a 409", async () => {
        userDb.listSignInMethods.mockResolvedValue(oauthOnly);
        sessionDb.signedInAt.mockResolvedValue(new Date());
        accountPurgeDb.anonymizeUser.mockResolvedValue({ status: "gone" });
        await expect(accountLinkService.deleteAccount(base)).rejects.toMatchObject({ status: 409 });
        expect(dispatchAuthOutbox).not.toHaveBeenCalled();
    });
});

describe("accountLinkService.confirmIdentity (shared by delete account and email change, audit L6)", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        failureGuards.loginIp.status.mockResolvedValue({ locked: false, retryAfter: 0 });
        failureGuards.login.status.mockResolvedValue({ locked: false, retryAfter: 0 });
    });

    it("is the sign-in check: wrong password fails both counters, the right one resets the pair", async () => {
        userDb.listSignInMethods.mockResolvedValue(withPassword);
        authService.checkPassword.mockResolvedValue(null);
        await expect(accountLinkService.confirmIdentity({ ...base, password: "wrong", action: "account.email_change" }))
            .rejects.toMatchObject({ status: 403, errorCode: "INVALID_CREDENTIALS" });
        expect(failureGuards.login.fail).toHaveBeenCalledWith("alice");

        authService.checkPassword.mockResolvedValue({ id: "u1" });
        await accountLinkService.confirmIdentity({ ...base, password: "right", action: "account.email_change" });
        expect(failureGuards.loginIp.reset).toHaveBeenCalledWith("alice|1.2.3.4");
        expect(accountPurgeDb.anonymizeUser).not.toHaveBeenCalled();
    });

    it("an OAuth-only account needs a recent sign-in", async () => {
        userDb.listSignInMethods.mockResolvedValue(oauthOnly);
        sessionDb.signedInAt.mockResolvedValue(new Date(Date.now() - 11 * 60_000));
        await expect(accountLinkService.confirmIdentity({ ...base, action: "account.email_change" }))
            .rejects.toMatchObject({ status: 403, errorCode: "RECENT_SIGN_IN_REQUIRED" });
    });
});

describe("accountLinkService.notifySignUpAttempt (audit B3-2)", () => {
    beforeEach(() => vi.clearAllMocks());

    it("queues a notice to the owner of the email, by public id (no address in the outbox)", async () => {
        userDb.publicIdByEmail.mockResolvedValue("u9");
        expect(await accountLinkService.notifySignUpAttempt({ email: "a@b.co", ip: "1.2.3.4" })).toBe(true);
        expect(emailTokenDb.enqueue).toHaveBeenCalledWith("email.signup_attempt", expect.objectContaining({ userId: "u9", ip: "1.2.3.4" }));
        expect(dispatchAuthOutbox).toHaveBeenCalledWith(["42"]);
    });

    it("sends nothing for an inactive or erased owner and never throws", async () => {
        userDb.publicIdByEmail.mockResolvedValue(null);
        expect(await accountLinkService.notifySignUpAttempt({ email: "a@b.co" })).toBe(true);
        expect(emailTokenDb.enqueue).not.toHaveBeenCalled();
        userDb.publicIdByEmail.mockRejectedValue(new Error("db down"));
        expect(await accountLinkService.notifySignUpAttempt({ email: "a@b.co" })).toBe(false);
    });

    it("mails one owner at most once an hour, keyed by the owner, and answers the same when limited", async () => {
        userDb.publicIdByEmail.mockResolvedValue("u9");
        signupNotice.check.mockResolvedValueOnce({ success: false, retryAfter: 1800 });
        expect(await accountLinkService.notifySignUpAttempt({ email: "a@b.co", ip: "5.6.7.8" })).toBe(true);
        expect(signupNotice.check).toHaveBeenCalledWith("u9");
        expect(emailTokenDb.enqueue).not.toHaveBeenCalled();
    });
});

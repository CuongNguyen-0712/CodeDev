import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Sign-up does not reveal whether an email is registered (audit B3-2): a taken email gets the same 201 and body
 * as a new account, after the same bcrypt hash, and the owner is mailed instead. A taken username stays a 409.
 */
const userDb = { signUp: vi.fn() };
vi.mock("@/db/user.db", () => ({ userDb }));
vi.mock("@/db/commerce.db", () => ({ commerceDb: {} }));
vi.mock("@/services/challenge.service", () => ({ challengeService: {} }));
vi.mock("@/lib/cacheKeys", () => ({ cacheKeys: {}, TTL: {}, rememberForUser: vi.fn(), invalidateUserCache: vi.fn() }));
vi.mock("@/lib/pusher", () => ({ publishToUser: vi.fn() }));
vi.mock("@/lib/auth.util", () => ({ BCRYPT_COST: 4 }));

const { userService } = await import("@/services/user.service");

const data = { username: "alice", email: "a@b.co", surname: "A", name: "B", password: "password1" };
const pgError = (code, message, constraint) => Object.assign(new Error(message), { code, constraint });

describe("userService.signUp", () => {
    beforeEach(() => vi.clearAllMocks());

    it("a taken email (sign_up's check) resolves as { emailTaken } after hashing the password", async () => {
        userDb.signUp.mockRejectedValue(pgError("P0001", "Email has been used, please try other email"));
        await expect(userService.signUp(data)).resolves.toEqual({ emailTaken: true });
        expect(userDb.signUp.mock.calls[0][0].password).toMatch(/^\$2[aby]\$/);
    });

    it("a taken email in a race (unique index on lower(email)) is the same", async () => {
        userDb.signUp.mockRejectedValue(pgError("23505", "duplicate key", "users_email_lower_uq"));
        await expect(userService.signUp(data)).resolves.toEqual({ emailTaken: true });
    });

    it("a taken username is still a 409 USERNAME_TAKEN (usernames are public)", async () => {
        userDb.signUp.mockRejectedValue(pgError("P0001", "Username has been used, please try other username"));
        await expect(userService.signUp(data)).rejects.toMatchObject({ status: 409, errorCode: "USERNAME_TAKEN" });
        userDb.signUp.mockRejectedValue(pgError("23505", "duplicate key", "users_username_key"));
        await expect(userService.signUp(data)).rejects.toMatchObject({ status: 409, errorCode: "USERNAME_TAKEN" });
    });
});

describe("POST /api/user/signup", () => {
    const signUp = vi.fn();
    const request = vi.fn(async () => true);
    const notifySignUpAttempt = vi.fn(async () => true);
    let POST;

    beforeEach(async () => {
        vi.resetModules();
        vi.doMock("@/services/user.service", () => ({ userService: { signUp } }));
        vi.doMock("@/services/emailVerification.service", () => ({ emailVerificationService: { request } }));
        vi.doMock("@/services/accountLink.service", () => ({ accountLinkService: { notifySignUpAttempt } }));
        vi.doMock("@/lib/rateLimit", () => ({
            RateLimiter: { getClientIp: () => "1.2.3.4" },
            rateLimiters: { signup: { limitRequest: async () => ({ allowed: true, headers: {} }) } },
        }));
        ({ POST } = await import("@/app/api/user/signup/route"));
        vi.clearAllMocks();
    });

    const body = { surname: "A", name: "B", email: "A@b.co", username: "alice", password: "password1", re_password: "password1" };
    const post = () => POST(new Request("http://localhost/api/user/signup", {
        method: "POST", headers: { origin: "http://localhost" }, body: JSON.stringify(body),
    }));

    it("answers a taken email exactly as a new account and mails the owner instead of a verification link", async () => {
        signUp.mockResolvedValueOnce({ public_id: "01NEW", username: "alice" });
        const fresh = await post();
        signUp.mockResolvedValueOnce({ emailTaken: true });
        const taken = await post();

        expect(taken.status).toBe(201);
        expect(taken.status).toBe(fresh.status);
        expect(await taken.json()).toEqual(await fresh.json());
        expect(request).toHaveBeenCalledTimes(1);
        expect(request).toHaveBeenCalledWith("01NEW");
        expect(notifySignUpAttempt).toHaveBeenCalledWith({ email: "a@b.co", ip: "1.2.3.4" });
    });
});

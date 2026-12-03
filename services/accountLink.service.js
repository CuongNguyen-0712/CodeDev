import { createElement } from "react";
import { render } from "@react-email/components";
import bcrypt from "bcryptjs";

import { accountPurgeDb } from "@/db/accountPurge.db";
import { emailTokenDb } from "@/db/emailToken.db";
import { sessionDb } from "@/db/session.db";
import { userDb } from "@/db/user.db";
import { ApiError } from "@/lib/error/apiError";
import { auditAuth } from "@/lib/authAudit";
import { BCRYPT_COST, generateRefreshToken, hashRefreshToken } from "@/lib/auth.util";
import { passwordTooLong } from "@/lib/definition";
import { invalidateUserCache } from "@/lib/cacheKeys";
import { verifiedProviderEmail } from "@/lib/oauthEmail";
import { sendMail } from "@/lib/mail";
import { failureGuards, rateLimiters } from "@/lib/rateLimit";
import { authService } from "@/services/auth.service";
import { dispatchAuthOutbox } from "@/services/authOutbox.service";

import AccountEmailTemplate from "@/components/templates/accountEmailTemplate";

/**
 * GitHub / Google accounts on an existing user (docs/email-verification-plan.md 10.4-10.5, 11):
 * pending OAuth claim confirmed by email (11.1 claim with a new password, 11.3 B confirm),
 * "connected" / "disconnected" notices, and the Settings list / disconnect. Mail goes through
 * the auth outbox like the verification email.
 */

export const PROVIDER_LABEL = { github: "GitHub", google: "Google" };
const LINK_TTL_SEC = 30 * 60;
// An OAuth-only account deletes itself only this soon after signing in (no password to re-enter). Not REAUTH_REQUIRED: lib/axios.js reads that code as an admin step-up.
const REAUTH_WINDOW_MS = 10 * 60 * 1000;
const hashToken = (token) => hashRefreshToken(`link-account|${token}`);
// Mail has no viewer time zone: "13 Nov 2026, 10:00 UTC".
const formatWhen = (value) =>
    `${new Date(value).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "UTC" })} UTC`;

/** Queues an outbox event and processes it right away. Never throws. */
async function queue(eventType, payload) {
    try {
        const outboxId = await emailTokenDb.enqueue(eventType, payload);
        await dispatchAuthOutbox([outboxId]);
        return true;
    } catch (error) {
        console.error(`[account-link] could not queue ${eventType}:`, error?.message);
        return false;
    }
}

async function mail(to, subject, props) {
    const message = createElement(AccountEmailTemplate, props);
    await sendMail({ to, subject, html: await render(message), text: await render(message, { plainText: true }) });
}

// 23505: a concurrent link inserted the same account; a second pass sees who owns it (CD409).
const linkWithRetry = (args) =>
    authService.linkProviderAccount(args).catch((err) => (err?.code === "23505" ? authService.linkProviderAccount(args) : Promise.reject(err)));

export const accountLinkService = {
    /**
     * "Connect" from Settings (plan 10.4): links the provider account to the user of the intent
     * cookie (`intent` = { userId, sessionId }). Returns `{ status: "linked" }` or `{ status:
     * <Settings linkError code>, conflict? }`; `conflict` (an unverified owner, plan 12.4) is what
     * the caller stores in the link-conflict cookie.
     */
    connectFromSettings: async ({ intent, account, profile, ip = null }) => {
        const provider = account.provider;

        let active = null;
        try {
            active = await authService.getSessionStatus(intent.sessionId);
        } catch {
            return { status: "Callback" };
        }
        if (!active || active.userId !== intent.userId) return { status: "LinkExpired" };

        // Ownership is proven by the OAuth round trip itself; the email is only shown and audited.
        const providerEmail = await verifiedProviderEmail({ provider, account, profile }).catch(() => null);
        const conflictOf = () => accountLinkService.linkConflict({ userId: intent.userId, provider, providerAccountId: account.providerAccountId });

        try {
            // One account per provider (accounts_user_provider_uq): a second one is refused.
            const { providers } = await accountLinkService.listMethods(intent.userId);
            if (providers.some((p) => p.provider === provider)) return { status: "AlreadyConnected" };

            // A provider account nobody has linked yet, whose verified email belongs to another verified
            // CodeDev account, is refused: that email is the other account's identity. The learner
            // connects one with a different email. (Already linked to someone: the CD409 path below.)
            if (providerEmail) {
                const [owned, emailOwner] = await Promise.all([
                    conflictOf(),
                    userDb.emailOwnedByOther({ userId: intent.userId, email: providerEmail }),
                ]);
                if (!owned && emailOwner?.verified) {
                    auditAuth("account.link_refused", { userId: intent.userId, sessionId: intent.sessionId, ip, provider, reason: "email_in_use" });
                    return { status: "EmailInUse" };
                }
            }

            await linkWithRetry({ userId: intent.userId, provider, providerAccountId: account.providerAccountId, providerEmail });
        } catch (err) {
            if (err?.code === "CD409") {
                // Unverified owner (plan 12.4): the caller offers to switch to them.
                const conflict = await conflictOf().catch(() => null);
                return { status: "OAuthAccountInUse", conflict: conflict && !conflict.email_verified ? conflict : null };
            }
            console.error("[auth] Connecting from Settings failed:", err);
            return { status: "Callback" };
        }

        auditAuth("account.linked", { userId: intent.userId, sessionId: intent.sessionId, ip, provider, reason: "settings" });
        await invalidateUserCache(intent.userId);
        await accountLinkService.notify({ userId: intent.userId, provider, action: "connected", ip });
        return { status: "linked" };
    },

    /**
     * Pending OAuth claim (plan 11.1, 11.3 B): mails the owner of `link.targetUserId` a link that
     * confirms it. `link.mode`: 'claim' (unverified account) | 'confirm' (verified account).
     * Limited to 3 mails / 15 min per account (own bucket). Never throws.
     * @returns {Promise<{ sent: boolean, retryAfter?: number }>}
     */
    requestLinkEmail: async (link) => {
        const limit = await rateLimiters.emailVerify.check(`link:${link.targetUserId}`);
        if (!limit.success) return { sent: false, retryAfter: limit.retryAfter };

        const sent = await queue("email.link_requested", {
            userId: link.targetUserId,
            provider: link.provider,
            providerAccountId: link.providerAccountId,
            providerEmail: link.providerEmail,
            mode: link.mode === "confirm" ? "confirm" : "claim",
        });
        return { sent };
    },

    /** Outbox handler for "email.link_requested". Throws when sending fails (retried). */
    sendLinkEmail: async ({ userId, provider, providerAccountId, providerEmail, mode = "claim" }) => {
        const token = generateRefreshToken();
        const issued = await emailTokenDb.issue({
            userPublicId: userId,
            purpose: "link_account",
            tokenHash: hashToken(token),
            ttlSec: LINK_TTL_SEC,
            payload: { provider, providerAccountId, providerEmail, mode },
        });
        if (!issued) return; // blocked, deleted, email changed or verified meanwhile

        const label = PROVIDER_LABEL[provider] || provider;
        const url = `${process.env.NEXTAUTH_URL}/auth/link/confirm?token=${token}&mode=${mode}&provider=${provider}`;
        const claim = mode === "claim";
        await mail(issued.email, `Confirm linking ${label} to your CodeDev account`, {
            preview: `Someone signed in with ${label} using ${issued.email}.`,
            heading: `Link ${label} to your account`,
            lines: [
                `Hi ${issued.name?.trim() || "there"}, someone signed in with a ${label} account that uses ${issued.email} and asked to link it to your CodeDev account.`,
                claim
                    ? "If this was you, confirm below and choose a new password. Confirming signs you out on every device and removes your other sign-in methods, including your current password."
                    : `If this was you, confirm below. You can then sign in with ${label} or your current sign-in method.`,
            ],
            action: { label: claim ? `Link ${label} and set a password` : `Link ${label}`, url },
            note: "This link expires in 30 minutes. If you did not ask for this, ignore this email: nothing changes.",
        });
    },

    /**
     * Explicit confirmation of a pending claim. `password` (the new one) is required for a claim.
     * @returns {Promise<{ status: "linked" | "password_required" | "weak_password" | "expired" | "invalid" | "in_use",
     *                     mode?: string, provider?: string, username?: string }>}
     */
    confirmLink: async (token, password = null) => {
        if (typeof token !== "string" || !/^[0-9a-f]{80}$/.test(token)) return { status: "invalid" };
        // Same rule as sign-up; 72 bytes is bcrypt's limit (longer input is silently cut).
        if (password != null && (typeof password !== "string" || password.length < 8 || passwordTooLong(password))) {
            return { status: "weak_password" };
        }

        let result;
        try {
            const passwordHash = password ? await bcrypt.hash(password, BCRYPT_COST) : null;
            result = await emailTokenDb.confirmLink({ tokenHash: hashToken(token), passwordHash });
        } catch (error) {
            // CD409: the provider account belongs to someone else; 23505: it just became theirs.
            if (error?.code === "CD409" || error?.code === "23505") return { status: "in_use" };
            throw error;
        }
        if (result.status !== "linked") return { status: result.status, mode: result.mode };

        if (result.outboxIds.length) await dispatchAuthOutbox(result.outboxIds);
        await invalidateUserCache(result.userId);
        const claim = result.mode === "claim";
        if (claim) await failureGuards.login.reset(result.username).catch(() => { });
        auditAuth("account.linked", { userId: result.userId, provider: result.provider, reason: claim ? "claim" : "email" });
        await accountLinkService.notify({ userId: result.userId, provider: result.provider, action: "connected", passwordChanged: claim });
        return { status: "linked", mode: result.mode, provider: result.provider, username: result.username };
    },

    /** "connected" / "disconnected" notice to the account's email. Never throws. */
    notify: ({ userId, provider, action, ip = null, passwordChanged = false }) =>
        queue("email.account_notice", { userId, provider, action, ip, passwordChanged, at: new Date().toISOString() }),

    /** Outbox handler for "email.account_notice". */
    sendNotice: async ({ userId, provider, action, ip, passwordChanged = false, at }) => {
        const to = await userDb.getMailRecipient({ userId });
        if (!to) return;

        const label = PROVIDER_LABEL[provider] || provider;
        const connected = action === "connected";
        const when = formatWhen(at);
        await mail(to.email, `${label} was ${connected ? "connected to" : "disconnected from"} your CodeDev account`, {
            preview: `You can ${connected ? "now" : "no longer"} sign in to CodeDev with ${label}.`,
            heading: `${label} ${connected ? "connected" : "disconnected"}`,
            lines: [
                `Hi ${to.name?.trim() || "there"}, a ${label} account was ${connected ? "connected to" : "disconnected from"} your CodeDev account on ${when}${ip ? ` from IP ${ip}` : ""}.`,
                // The biggest change goes first.
                ...(passwordChanged ? ["We changed your password, removed your other sign-in methods and signed out every device."] : []),
                connected ? `You can now sign in with ${label}.` : `You can no longer sign in with that ${label} account.`,
            ],
            note: connected
                ? "Not you? Sign in, disconnect it under Sign-in methods, then sign out your other devices."
                : "Not you? Sign in and check your sign-in methods and active sessions.",
            noteAction: {
                label: "Open Settings",
                url: `${process.env.NEXTAUTH_URL}/settings#${connected ? "settings-signin" : "settings-sessions"}`,
            },
        });
    },

    /**
     * Sign-up with an email that already has an account (audit B3-2): the sign-up answers as usual and the owner is
     * told instead. Returns what a verification request would (queued or not). Never throws.
     */
    notifySignUpAttempt: async ({ email, ip = null }) => {
        try {
            const userId = await userDb.publicIdByEmail({ email });
            // An inactive or erased owner gets nothing; the caller still answers as for a new account.
            if (!userId) return true;
            // One notice per owner per hour; when limited nothing is sent and the caller answers the same.
            if (!(await rateLimiters.signupNotice.check(userId)).success) return true;
            return await queue("email.signup_attempt", { userId, ip, at: new Date().toISOString() });
        } catch (error) {
            console.error("[account-link] could not queue email.signup_attempt:", error?.message);
            return false;
        }
    },

    /** Outbox handler for "email.signup_attempt". */
    sendSignUpAttempt: async ({ userId, ip, at }) => {
        const to = await userDb.getMailRecipient({ userId });
        if (!to) return;

        await mail(to.email, "Someone tried to sign up to CodeDev with your email", {
            preview: "Your account is unchanged. You can sign in as usual.",
            heading: "Sign-up attempt with your email",
            lines: [
                `Hi ${to.name?.trim() || "there"}, someone tried to create a new CodeDev account with this email on ${formatWhen(at)}${ip ? ` from IP ${ip}` : ""}.`,
                "No account was created and nothing changed on yours. If it was you, sign in with your existing account instead.",
            ],
            note: "Not you? You can ignore this email.",
            noteAction: { label: "Sign in", url: `${process.env.NEXTAUTH_URL}/auth` },
        });
    },

    /** `{ owner_username, email_verified, deletable, purge_after }` of a refused Connect (plan 12.4), or null. */
    linkConflict: ({ userId, provider, providerAccountId }) => userDb.getLinkConflict({ userId, provider, providerAccountId }),

    /** "Delete and switch" (plan 12.4): deletes the signed-in, never-verified account right now. */
    deleteUnverified: async ({ userId, sessionId = null, ip = null }) => {
        const result = await accountPurgeDb.purgeUser({ userPublicId: userId, requested: true });
        if (result.status === "gone") {
            throw new ApiError("This account is verified, or was never deletable here.", 409, { code: "NOT_DELETABLE", expose: true });
        }
        if (result.status === "skipped") {
            throw new ApiError("This account has purchase history and cannot be deleted here.", 409, { code: "NOT_DELETABLE", expose: true });
        }

        auditAuth("account.purged", { userId, sessionId, ip, reason: "user_requested", count: result.files });
        // As the maintenance job does: sessions to Redis, files to storage, chat files (all queued in the outbox).
        await dispatchAuthOutbox(result.outboxIds);
    },

    /**
     * Settings > Delete account (audit B5-1): any account, anonymized in place (accountPurgeDb.anonymizeUser).
     * With a password the owner re-enters it, counted against the sign-in locks with the sign-in error; an
     * OAuth-only account must have signed in within REAUTH_WINDOW_MS instead.
     */
    /**
     * Re-authentication before a sensitive change (delete account, change email; audits B5-1, L6): the current
     * password, counted like a sign-in (same locks, same error); an OAuth-only account must have signed in within
     * the last 10 minutes. `action` names the audit event (`<action>.failed`). Status 403, not 401: lib/axios.js
     * would refresh and replay a 401.
     */
    confirmIdentity: async ({ userId, username, sessionId, password, ip = null, action }) => {
        const methods = await userDb.listSignInMethods({ userId });
        if (methods.some((m) => m.provider === "credentials" && m.has_password)) {
            const wrong = () => new ApiError("Invalid credentials, try again", 403, { code: "INVALID_CREDENTIALS", expose: true });
            // As the sign-in form: nobody legitimate sends more, and it is refused before any lock key or compare.
            if (typeof password !== "string" || !password || password.length > 1024) throw wrong();

            const pair = `${username}|${ip}`;
            const [pairLock, accountLock] = await Promise.all([failureGuards.loginIp.status(pair), failureGuards.login.status(username)]);
            const lock = pairLock.locked ? pairLock : accountLock;
            if (lock.locked) {
                throw new ApiError("Too many attempts. Please wait and try again.", 429, { code: "RATE_LIMITED", expose: true, retryAfter: lock.retryAfter });
            }
            const user = await authService.checkPassword({ username, password });
            if (user?.id !== userId) {
                await Promise.all([failureGuards.loginIp.fail(pair), failureGuards.login.fail(username)]);
                auditAuth(`${action}.failed`, { userId, sessionId, ip, reason: "invalid_credentials" });
                throw wrong();
            }
            await failureGuards.loginIp.reset(pair);
        } else {
            const signedInAt = await sessionDb.signedInAt({ sessionId, userPublicId: userId });
            if (!signedInAt || new Date(signedInAt).getTime() < Date.now() - REAUTH_WINDOW_MS) {
                throw new ApiError("Sign in again, then try again within 10 minutes.", 403, { code: "RECENT_SIGN_IN_REQUIRED", expose: true });
            }
        }
    },

    deleteAccount: async ({ userId, username, sessionId, password, ip = null }) => {
        await accountLinkService.confirmIdentity({ userId, username, sessionId, password, ip, action: "account.delete" });

        const result = await accountPurgeDb.anonymizeUser({ userPublicId: userId });
        if (result.status === "blocked") {
            throw new ApiError("The last active super admin cannot delete their account.", 409, { code: "LAST_SUPER_ADMIN", expose: true });
        }
        if (result.status !== "deleted") throw new ApiError("This account is already deleted.", 409, { code: "NOT_DELETABLE", expose: true });

        auditAuth("account.deleted", { userId, sessionId, ip, reason: "user_requested", count: result.files });
        await invalidateUserCache(userId);
        await dispatchAuthOutbox(result.outboxIds); // sessions, storage and chat files, queued in the transaction
    },

    /** Settings > Sign-in methods. */
    listMethods: async (userId) => {
        const rows = await userDb.listSignInMethods({ userId });
        return {
            password: rows.some((r) => r.provider === "credentials" && r.has_password),
            providers: rows
                .filter((r) => r.provider !== "credentials")
                .map((r) => ({ provider: r.provider, email: r.provider_email, connectedAt: r.created_at })),
        };
    },

    unlink: async ({ userId, provider, ip = null }) => {
        if (!Object.hasOwn(PROVIDER_LABEL, provider)) throw new ApiError("Unknown sign-in method.", 400, { expose: true });

        const result = await userDb.unlinkProvider({ userId, provider });
        if (result === "not_linked") throw new ApiError(`${PROVIDER_LABEL[provider]} is not connected.`, 404, { expose: true });
        if (result === "last_method") {
            throw new ApiError("Add another sign-in method before disconnecting this one.", 409, { code: "LAST_SIGN_IN_METHOD", expose: true });
        }

        auditAuth("account.unlinked", { userId, provider, ip });
        await invalidateUserCache(userId);
        await accountLinkService.notify({ userId, provider, action: "disconnected", ip });
    },
};

export default accountLinkService;

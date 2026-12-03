import NextAuth from "next-auth";
import GithubProvider from "next-auth/providers/github";
import GoogleProvider from "next-auth/providers/google";
import CredentialsProvider from "next-auth/providers/credentials";
import { headers } from "next/headers";

import { ApiError } from "@/lib/error/apiError";
import { RateLimiter, rateLimiters, failureGuards } from "@/lib/rateLimit";
import { AUTH } from "@/lib/authConfig";
import { encodeAuthJwt, decodeAuthJwt, tokenAccessExpiresAt, tokenSessionId } from "@/lib/authJwt";
import {
    setRefreshCookie, clearRefreshCookie, setLinkCookie,
    readLinkIntentCookie, clearLinkIntentCookie, setLinkConflictCookie,
} from "@/lib/authCookies";
import { auditAuth, withAuthAudit } from "@/lib/authAudit";
import { readAuthToken } from "@/lib/session";
import { verifiedProviderEmail } from "@/lib/oauthEmail";
import { capName, splitDisplayName, usernameBase } from "@/lib/username";
import { accountLinkService } from "@/services/accountLink.service";
import { authService } from "@/services/auth.service";

import { SESSION_ERROR, isFatalSessionError } from "@/constants/auth";

/**
 * Auth model:
 *   - next-auth session cookie = access credential (encrypted JWT: user, `sid`, `accessExpiresAt`,
 *     iss/aud). Valid for AUTH_ACCESS_TOKEN_TTL_SECONDS; renewed only by POST /api/auth/refresh.
 *   - refresh token = opaque random token in its own HttpOnly cookie (lib/authCookies), never in
 *     the JWT, JSON, storage or logs. Rotated only by /api/auth/refresh (one PG transaction).
 *   - This jwt callback therefore never rotates anything; on /api/auth/session it only re-checks
 *     revocation every SESSION_CHECK_INTERVAL_MS and upgrades legacy cookies.
 */


async function requestMeta() {
    try {
        const list = await headers();
        return { userAgent: list.get("user-agent"), ip: RateLimiter.getClientIp(list) };
    } catch {
        return { userAgent: null, ip: null };
    }
}

function readHeader(req, name) {
    const h = req?.headers;
    if (!h) return null;
    return typeof h.get === "function" ? h.get(name) : h[name];
}

const authError = (code) => `/auth/error?error=${code}`;
const settingsResult = (query) => `/settings?${query}#settings-signin`;

/**
 * "Connect" from Settings (plan 10.4): accountLinkService links the account, this maps the outcome
 * to a Settings URL. Returning a URL means next-auth writes no new session, so the current one
 * (cookies, `sid`, other tabs) stays exactly as it was.
 */
async function connectFromSettings({ intent, account, profile, meta }) {
    await clearLinkIntentCookie();
    const provider = account.provider;
    const { status, conflict } = await accountLinkService.connectFromSettings({ intent, account, profile, ip: meta.ip });

    if (conflict) {
        await setLinkConflictCookie({
            userId: intent.userId, sessionId: intent.sessionId, provider,
            ownerUsername: conflict.owner_username, deletable: conflict.deletable, purgeAfter: conflict.purge_after,
        });
    }
    return settingsResult(status === "linked" ? `linked=${provider}` : `linkError=${status}&provider=${provider}`);
}

/**
 * OAuth sign-in decision (docs/email-verification-plan.md 10.3, 11). Returns true with the signed-in
 * user stored on `user.codedev` (next-auth hands the same object to the jwt callback when there
 * is no adapter), or a URL to redirect to.
 */
async function providerSignIn({ user, account, profile }) {
    const provider = account.provider;
    const meta = await requestMeta();

    // Connect only when the browser still carries the session that pressed "Connect"; a stale
    // intent (signed out, another account since) is dropped and this is an ordinary sign-in.
    const intent = await readLinkIntentCookie();
    if (intent) {
        const current = await readAuthToken();
        if (intent.provider === provider && current?.id === intent.userId && String(tokenSessionId(current)) === intent.sessionId) {
            return connectFromSettings({ intent, account, profile, meta });
        }
        await clearLinkIntentCookie();
    }

    let email;
    try {
        email = await verifiedProviderEmail({ provider, account, profile });
    } catch {
        auditAuth("login.failed", { provider, stage: "provider_email", reason: "unavailable", retryable: true });
        return authError("ProviderUnavailable");
    }
    if (!email) {
        auditAuth("login.failed", { ip: meta.ip, provider, reason: "email_unverified" });
        return authError("OAuthEmailUnverified");
    }

    const fallbackName = provider === "github" ? profile?.login : email.split("@")[0];
    const names = provider === "google" && profile?.given_name
        ? { surname: capName(profile.family_name || profile.given_name), name: capName(profile.given_name) }
        : splitDisplayName(profile?.name, fallbackName);

    try {
        const { result, user: dbUser } = await authService.signInWithProvider({
            username: usernameBase(fallbackName),
            email,
            image: user.image || null,
            accountProvider: provider,
            providerAccountId: account.providerAccountId,
            surname: names.surname,
            name: names.name,
            userAgent: meta.userAgent,
            ip: meta.ip,
        });

        if (result === "blocked") {
            auditAuth("login.failed", { userId: dbUser.id, ip: meta.ip, provider, reason: "blocked" });
            return authError("AccessDenied");
        }

        // Pending OAuth claim (plan 11.1 / 11.3 B): an account with this email exists. No session;
        // the owner confirms by the link mailed right now. The cookie only feeds /auth/link.
        if (result === "link_required" || result === "confirm_required") {
            const link = {
                provider,
                providerAccountId: account.providerAccountId,
                providerEmail: email,
                targetUserId: dbUser.id,
                targetUsername: dbUser.username,
                targetEmail: dbUser.email,
                mode: result === "confirm_required" ? "confirm" : "claim",
            };
            await setLinkCookie(link);
            auditAuth("account.link_required", { userId: dbUser.id, ip: meta.ip, provider, reason: link.mode });
            await accountLinkService.requestLinkEmail(link);
            return "/auth/link";
        }


        user.codedev = dbUser;
        return true;
    } catch {
        auditAuth("login.failed", { provider, stage: "provider_signin", reason: "unavailable", retryable: true });
        return authError("Callback");
    }
}

// Claims of a freshly signed-in session. The refresh token itself goes to its cookie only.
async function startSession(token, user) {
    const session = user.session;
    const fields = { userId: user.id, sessionId: session.sessionId, stage: "refresh_cookie" };
    try {
        await setRefreshCookie(session.refreshToken, session.refreshExpiresAt);
        auditAuth("login.cookie_prepared", fields);
    } catch {
        auditAuth("login.failed", { ...fields, reason: "cookie_write", retryable: true });
        throw new Error("AUTH_UNAVAILABLE");
    }

    const now = Date.now();
    return {
        name: token.name,
        email: user.email,
        picture: token.picture,
        id: user.id,
        username: user.username,
        provider: user.provider,
        image: user.image,
        role: user.role,
        permissions: user.permissions,
        sid: session.sessionId,
        accessExpiresAt: now + AUTH.ACCESS_TTL_SEC * 1000,
        checkedAt: now,
        verifyLockAt: user.verifyLockAt ?? null,
    };
}

export const authOptions = {
    session: {
        strategy: "jwt",
        // The session JWT cookie never outlives the session's idle window.
        maxAge: AUTH.SESSION_IDLE_TTL_SEC,
    },

    jwt: {
        encode: encodeAuthJwt,
        decode: decodeAuthJwt,
    },

    logger: {
        error(code) { auditAuth("nextauth.failed", { stage: "nextauth", reason: code }); },
        warn(code) { auditAuth("nextauth.warning", { stage: "nextauth", reason: code }); },
        debug() {},
    },
    providers: [
        GithubProvider({
            clientId: process.env.GITHUB_ID,
            clientSecret: process.env.GITHUB_SECRET,
            authorization: {
                params: {
                    scope: "read:user user:email",
                },
            },
        }),

        GoogleProvider({
            clientId: process.env.GOOGLE_ID,
            clientSecret: process.env.GOOGLE_SECRET,
            authorization: {
                params: {
                    scope: "openid email profile",
                },
            }
        }),

        CredentialsProvider({
            name: "credentials",
            credentials: {
                username: {},
                password: {},
            },
            // Thrown messages are shown to the user (signIn(...).error), so keep them safe.
            async authorize(credentials, req) {
                const username = String(credentials?.username || "").trim();
                const password = String(credentials?.password || "");

                if (!username || !password) {
                    throw new Error("INVALID_CREDENTIALS");
                }
                // Before any lock key or DB call: nobody legitimate has a longer username (varchar 255) or password.
                if (username.length > 255 || password.length > 1024) {
                    throw new Error("INVALID_CREDENTIALS");
                }

                const ip = RateLimiter.getClientIp(req);

                const ipCheck = await rateLimiters.auth.check(ip);
                if (!ipCheck.success) {
                    auditAuth("login.failed", { ip, reason: "rate_limited" });
                    throw new Error(`RATE_LIMITED:${ipCheck.retryAfter}`);
                }

                const pair = `${username}|${ip}`;
                const [pairLock, accountLock] = await Promise.all([failureGuards.loginIp.status(pair), failureGuards.login.status(username)]);
                const lock = pairLock.locked ? pairLock : accountLock;
                if (lock.locked) {
                    auditAuth("login.failed", { ip, reason: "account_locked" });
                    throw new Error(`RATE_LIMITED:${lock.retryAfter}`);
                }

                try {
                    const user = await authService.login({
                        username,
                        password,
                        userAgent: readHeader(req, "user-agent"),
                        ip,
                    });

                    // Only this pair: the account backstop decays by itself, so a guesser cannot clear it by signing in elsewhere.
                    await failureGuards.loginIp.reset(pair);
                    return user;
                } catch (err) {
                    if (err instanceof ApiError && err.status === 401) {
                        await Promise.all([failureGuards.loginIp.fail(pair), failureGuards.login.fail(username)]);
                        auditAuth("login.failed", { ip, reason: "invalid_credentials" });
                        throw new Error("INVALID_CREDENTIALS");
                    }

                    if (err instanceof ApiError && err.status < 500) {
                        auditAuth("login.failed", { stage: "credentials", reason: "access_denied", status: err.status });
                        throw new Error("ACCESS_DENIED");
                    }

                    auditAuth("login.failed", { stage: "credentials", reason: "unavailable", retryable: true });
                    throw new Error("AUTH_UNAVAILABLE");
                }
            }
        }),
    ],

    callbacks: {
        // Decides who signs in; jwt only turns the result into a session.
        async signIn({ user, account, profile }) {
            if (account?.provider === "credentials") return true;
            return providerSignIn({ user, account, profile });
        },

        async jwt({ token, user, account, trigger }) {
            // ---- Sign in: the session was committed to PostgreSQL by authService.createSession.
            if (account && user) {
                return startSession(token, account.provider === "credentials" ? user : user.codedev);
            }

            // ---- Existing session (GET/POST /api/auth/session)
            if (isFatalSessionError(token.error)) {
                return token;
            }

            // Cookies minted before the refresh token moved out of the JWT: move it to its own
            // cookie once and drop it from the JWT (it is HMAC-hashed in PG, so it keeps working).
            if (token.refreshToken) {
                await setRefreshCookie(token.refreshToken, Date.now() + AUTH.SESSION_IDLE_TTL_SEC * 1000);
                token = {
                    ...token,
                    sid: tokenSessionId(token),
                    accessExpiresAt: tokenAccessExpiresAt(token),
                };
                delete token.refreshToken;
                delete token.tokenId;
                delete token.sessionId;
                delete token.expiresAt;
            }

            const sessionId = tokenSessionId(token);
            if (!sessionId) {
                return { ...token, error: SESSION_ERROR.INVALID };
            }

            // useSession().update() after the email was verified (plan 12.3): the lock comes from
            // PostgreSQL, never from the data the client sends with update().
            if (trigger === "update") {
                try {
                    token = { ...token, verifyLockAt: await authService.getVerifyLockAt(token.id) };
                } catch {
                    auditAuth("session.lock_check.failed", { stage: "postgres", reason: "unavailable", retryable: true });
                }
            }

            const now = Date.now();
            if (now - (Number(token.checkedAt) || 0) > AUTH.SESSION_CHECK_INTERVAL_MS) {
                try {
                    const active = await authService.getSessionStatus(sessionId);
                    if (!active) {
                        return { ...token, error: SESSION_ERROR.REVOKED };
                    }
                    return { ...token, checkedAt: now };
                } catch {
                    // Cannot verify right now (503): keep the session, check again next poll.
                    auditAuth("session.session_check.failed", { stage: "postgres", reason: "unavailable", retryable: true });
                }
            }

            return token;
        },

        async session({ token }) {
            return {
                user: {
                    id: token.id,
                    username: token.username,
                    image: token.image,
                    email: token.email,
                    provider: token.provider,
                    role: token.role,
                    permissions: token.permissions,
                    sessionId: tokenSessionId(token),
                },
                // When the access state ends; the client refreshes shortly before it.
                accessExpiresAt: tokenAccessExpiresAt(token),
                verifyLockAt: token.verifyLockAt ?? null,
                error: token.error,
            };
        },
    },

    events: {
        // next-auth's own sign-out also ends the server session and drops the refresh cookie,
        // so a client that skips POST /api/auth/logout cannot leave a live session behind.
        async signOut({ token }) {
            const sessionId = tokenSessionId(token);
            if (token?.id && sessionId) {
                await authService.logout({ userId: token.id, sessionId }).catch(() => {
                    auditAuth("session.revoke.failed", { stage: "postgres", reason: "unavailable", retryable: true });
                });
            }
            await clearRefreshCookie().catch(() => auditAuth("logout.failed", { stage: "refresh_cookie", reason: "cookie_write" }));
        },
    },

    pages: {
        signIn: "/auth",
        error: "/auth/error",
    }
};

const handler = withAuthAudit(NextAuth(authOptions));
export { handler as GET, handler as POST };

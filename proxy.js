import { NextResponse } from 'next/server'
import { getToken } from 'next-auth/jwt'
import createMiddleware from 'next-intl/middleware'

import { canAccessRoute } from '@/auth/can'

import { routeConfig } from "@/auth/route.config";

import { ACCESS } from "@/auth/access";

import { isFatalSessionError } from "@/constants/auth";
import { adminEnabled, adminIpAllowed, isAdminPath } from "@/lib/adminMode";
import { ADMIN_CSP_HEADER, adminCsp, isAdminPage } from "@/lib/adminCsp";
import { decodeAuthJwt } from "@/lib/authJwt";
import { isVerifyLocked, safeNextPath, VERIFY_REQUIRED_PATH } from "@/lib/verifyLock";
import { pageExists } from "@/lib/pageExistence";
import { RateLimiter } from "@/lib/rateLimit";
import { DEFAULT_LOCALE, splitLocale, withLocale } from "@/lib/localization/locale.config";
import { routing } from "@/i18n/routing";

import { match } from "path-to-regexp";

// Session JWT (possibly chunked) and the refresh cookie of a session the server already ended.
const SESSION_COOKIE_NAMES = ['next-auth.session-token', '__Secure-next-auth.session-token', 'cd_refresh', '__Host-cd_refresh']

const handleI18n = createMiddleware(routing)
// The same routing without Accept-Language / NEXT_LOCALE: what a path is when nobody's language moves it.
const handleI18nUndetected = createMiddleware({ ...routing, localeDetection: false, localeCookie: false })

// The 404 page of that locale: the path matches no page under app/[locale], so its catch-all renders not-found.jsx.
// A bare `/_not-found` would be caught by [locale] as a locale and 404 inside the root layout (Next's unstyled page).
const notFoundPage = (req, locale) => NextResponse.rewrite(new URL(`/${locale}/__not-found`, req.url), { status: 404 })

// Admin, studio, files (first segment with a dot) and Next.js internals (`/_next/...`) are served outside the locale.
const isUnlocalized = (path) => /^\/(admin|studio)(\/|$)/.test(path) || /^\/(_|[^/]*\.)/.test(path)

// Decoded like next-intl decodes (`%25` kept), as the checks expect. A malformed path stays raw (Next.js answers 400).
const decodePath = (pathname) => {
    try {
        return decodeURI(pathname.replace(/%25/g, '%2525'))
    } catch {
        return pathname
    }
}

const findRoute = (pathname) => {
    return routeConfig.find(route => (
        match(route.path, { decode: decodeURIComponent })(pathname)
    ));
}

// Drops the (possibly chunked) session cookie of a session the server already ended.
const clearSessionCookie = (req, res) => {
    for (const { name } of req.cookies.getAll()) {
        if (SESSION_COOKIE_NAMES.some(base => name === base || name.startsWith(`${base}.`))) {
            // Browsers ignore a deletion of a prefixed cookie that is not Secure with Path=/.
            if (/^__(Secure|Host)-/.test(name)) res.cookies.set(name, '', { maxAge: 0, secure: true, path: '/' })
            else res.cookies.delete(name)
        }
    }
    return res
}

export default async function proxy(req) {
    // Same codec as next-auth: algorithm allowlist + iss/aud checks (lib/authJwt).
    const rawToken = await getToken({ req, decode: decodeAuthJwt })
    const pathname = req.nextUrl.pathname

    // next-intl decides first and every check runs on the path it serves (its rewrite target), so the two cannot
    // diverge on spelling (`/%76i/settings`, `/settings%20`). Admin / studio / files are classified on that path too,
    // then served outside the locale; an unprefixed path is served as `/en/...`, so only a typed non-default prefix 404s.
    const served = (res) => {
        const rewrite = res.headers.get('x-middleware-rewrite')
        return splitLocale(decodePath(rewrite ? new URL(rewrite).pathname : pathname))
    }
    // Admin switched off or a refused address: the area must look like an unknown URL (see below).
    // The admin layout repeats both checks. The IP allowlist covers /admin only (docs/admin-panel-plan.md), not /studio.
    const adminHidden = (path) => isAdminPath(path) && (!adminEnabled() || (/^\/admin(\/|$)/.test(path) && !adminIpAllowed(RateLimiter.getClientIp(req.headers, { trustedOnly: true }))))

    let i18n = handleI18n(req)
    if (i18n.headers.has('location')) {
        // Detection only moves learner pages: admin, studio and files would 404 under the detected locale.
        // A hidden admin area does take the redirect, like any unknown URL, so it 404s the same way.
        const undetected = handleI18nUndetected(req)
        const path = undetected.headers.has('location') ? null : served(undetected).path
        if (path === null || !isUnlocalized(path) || adminHidden(path)) return i18n
        i18n = undetected
    }
    const { locale, path } = served(i18n)
    const unlocalized = isUnlocalized(path)

    if (unlocalized && locale !== DEFAULT_LOCALE) {
        return notFoundPage(req, locale)
    }

    // Hidden admin: the same 404 page as an unknown URL, so the area does not show it exists.
    if (adminHidden(path)) {
        return notFoundPage(req, locale)
    }

    // A missing course / roadmap / profile id answers a real 404 here: the page itself could only
    // stream its not-found UI with a 200 (lib/pageExistence).
    if ((req.method === 'GET' || req.method === 'HEAD') && !(await pageExists(path))) {
        return notFoundPage(req, locale)
    }

    // A token flagged revoked / expired / invalid is as good as no token.
    const deadSession = Boolean(rawToken && isFatalSessionError(rawToken.error))
    const token = deadSession ? null : rawToken

    const route = findRoute(path)

    // Admin pages: the script policy goes on the request too, where Next.js reads its nonce (lib/adminCsp.js).
    const csp = isAdminPage(path) ? await adminCsp() : null
    const next = () => {
        if (!unlocalized) return i18n
        if (!csp) return NextResponse.next()
        const headers = new Headers(req.headers)
        headers.set(ADMIN_CSP_HEADER, csp.value)
        headers.set("x-admin-return-path", pathname + req.nextUrl.search)
        const res = NextResponse.next({ request: { headers } })
        res.headers.set(ADMIN_CSP_HEADER, csp.value)
        return res
    }
    const pass = () => deadSession ? clearSessionCookie(req, next()) : next()

    if (!route || route.access === ACCESS.PUBLIC) {
        return pass()
    }

    if (route.access === ACCESS.GUEST && token) {
        const target = safeNextPath(req.nextUrl.searchParams.get('next'))
        const targetPath = target.split(/[?#]/, 1)[0]
        const href = splitLocale(targetPath).prefixed || isUnlocalized(targetPath) ? target : withLocale(target, locale)
        return NextResponse.redirect(new URL(href, req.url))
    }

    if (route.access === ACCESS.PRIVATE || route.access === ACCESS.PROTECTED) {
        if (!token) {
            const target = deadSession
                ? new URL(withLocale(`/auth/error?error=${encodeURIComponent(rawToken.error)}`, locale), req.url)
                : new URL(withLocale('/auth', locale), req.url)
            // Learner and admin pages come back to where they were after sign-in (login reads it through safeNextPath).
            target.searchParams.set('next', pathname + req.nextUrl.search)

            const res = NextResponse.redirect(target)
            return deadSession ? clearSessionCookie(req, res) : res
        }

        if (route.access === ACCESS.PROTECTED) {
            const allowed = canAccessRoute({ pathname: path, user: token })

            if (!allowed) {
                return NextResponse.redirect(new URL(withLocale('/403', locale), req.url))
            }
        }

        // Grace period over, email still unverified (plan 12.3): every signed-in page asks to verify.
        if (isVerifyLocked(token)) {
            const target = new URL(withLocale(VERIFY_REQUIRED_PATH, locale), req.url)
            target.searchParams.set('next', pathname + req.nextUrl.search)
            const res = NextResponse.redirect(target)
            res.headers.set('Cache-Control', 'private, no-store, max-age=0')
            return res
        }

        // Signed-in pages must not be served from a browser / CDN cache after the user signs out.
        const res = pass()
        res.headers.set('Cache-Control', 'private, no-store, max-age=0')
        return res
    }

    return pass()
}
export const config = {
    matcher: [
        '/((?!_next/static|_next/image|favicon.ico|image/|font/|icons/|api/).*)',
    ],
}

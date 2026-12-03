'use client'
import { useEffect, useRef, useState } from "react"
import { useFormatter, useTranslations } from "next-intl"
import { Link, useRouter } from "@/i18n/navigation"
import { useSearchParams } from "next/navigation"
import { useSession } from "next-auth/react"
import { useQuery, useQueryClient } from "@tanstack/react-query"

import { authClient } from "@/clients/auth.client"
import { updateUserProfileAction } from "@/actions/user.actions"
import { callWithAuthRetry, unwrapActionResult } from "@/lib/actionResult"
import { EMAIL_PATTERN } from "@/lib/definition"
import { maskEmail } from "@/lib/utils"
import { isVerifyLocked, safeNextPath, signInHref, stripLocale } from "@/lib/verifyLock"
import { useLogOut } from "@/mutations/auth.mutation"
import { userKeys } from "@/keys/user.keys"
import { userQueries } from "@/queries/user.query"

import { Button } from "@/components/shadcn/button"
import { Input } from "@/components/shadcn/input"
import { Label } from "@/components/shadcn/label"
import { Spinner } from "@/components/shadcn/spinner"

import { LuMailWarning } from "react-icons/lu"

const COOLDOWN_SEC = 60

/**
 * /auth/verify-required (docs/email-verification-plan.md 12.3): where proxy.js and the API
 * clients send an account whose 7-day grace period ended. Leaves by itself once the email is
 * verified, in this tab or anywhere else (realtime refetches /api/user/me).
 */
export default function VerifyRequired() {
    const t = useTranslations("auth")
    const tc = useTranslations("common")
    const format = useFormatter()
    const formatDate = (value) => format.dateTime(new Date(value), { day: "numeric", month: "short", year: "numeric" })
    const router = useRouter()
    const next = safeNextPath(useSearchParams().get("next"))
    const queryClient = useQueryClient()
    const { data: session, status, update } = useSession()
    const { data: me } = useQuery(userQueries.me(status))
    // A new email needs the current password, or a recent sign-in when the account has none (audit L6).
    const { data: methods } = useQuery(userQueries.signInMethods(status))
    // Until the methods load (or if they fail) ask for the password: most accounts have one, and the server decides.
    const hasPassword = methods?.password ?? true
    const logoutMutation = useLogOut()

    const [sending, setSending] = useState(false)
    const [cooldown, setCooldown] = useState(0)
    const [message, setMessage] = useState(null)
    const [editing, setEditing] = useState(false)
    const [email, setEmail] = useState("")
    const [saving, setSaving] = useState(false)
    const [emailError, setEmailError] = useState(null)
    const [password, setPassword] = useState("")
    const [passwordError, setPasswordError] = useState(null)
    const leaving = useRef(false)

    // Not locked (any more): verified here or elsewhere -> refresh the claim, then go back.
    const locked = isVerifyLocked(session)
    const verified = me?.email_verified === true
    useEffect(() => {
        if (status !== "authenticated" || leaving.current) return
        if (locked && !verified) return
        leaving.current = true
        // `next` keeps the locale of the page the 403 came from; the router adds it back.
        const done = () => router.replace(stripLocale(next))
        if (locked) update().then(done, done)
        else done()
    }, [status, locked, verified, update, router, next])

    useEffect(() => {
        if (cooldown <= 0) return
        const timer = setTimeout(() => setCooldown((s) => s - 1), 1000)
        return () => clearTimeout(timer)
    }, [cooldown])

    if (status === "unauthenticated") {
        return (
            <section className="flex w-full max-w-md flex-col items-start gap-4">
                <h1 className="text-2xl font-semibold tracking-tight text-foreground">{t("verifyRequired.signInTitle")}</h1>
                <Button asChild><Link href={signInHref(next)}>{t("signIn")}</Link></Button>
            </section>
        )
    }

    if (status === "loading" || !me || !locked || verified) {
        return (
            <section className="flex flex-col items-center gap-3 py-16 text-muted-foreground" aria-busy="true">
                <Spinner />
            </section>
        )
    }

    const handleResend = async () => {
        setSending(true)
        setMessage(null)
        try {
            await authClient.resendVerification()
            setMessage(t("banner.sentInbox"))
            setCooldown(COOLDOWN_SEC)
        } catch (err) {
            setMessage(err?.message || t("sendFailed"))
        } finally {
            setSending(false)
        }
    }

    const handleChangeEmail = async (event) => {
        event.preventDefault()
        const value = email.trim().toLowerCase()
        if (!EMAIL_PATTERN.test(value)) {
            setEmailError(t("verifyRequired.emailInvalid"))
            return
        }
        if (methods?.password && !password) {
            setPasswordError(t("verifyRequired.passwordRequired"))
            return
        }
        setSaving(true)
        setEmailError(null)
        setPasswordError(null)
        try {
            unwrapActionResult(await callWithAuthRetry(() => updateUserProfileAction(hasPassword ? { email: value, currentPassword: password } : { email: value })))
            await queryClient.invalidateQueries({ queryKey: userKeys.me() })
            setEditing(false)
            setEmail("")
            setPassword("")
            setMessage(t("verifyRequired.emailUpdated", { email: maskEmail(value) }))
            setCooldown(COOLDOWN_SEC)
        } catch (err) {
            if (err?.code === "INVALID_CREDENTIALS") setPasswordError(t("verifyRequired.wrongPassword"))
            // The password check's lock (sign-in failures), not the email's.
            else if (err?.code === "RATE_LIMITED") setPasswordError(err.message)
            else setEmailError(err?.message || t("verifyRequired.updateFailed"))
        } finally {
            setSaving(false)
        }
    }

    const handleSignOut = () => {
        if (logoutMutation.isPending) return
        logoutMutation.mutate()
    }

    return (
        <section className="flex w-full max-w-md flex-col items-start gap-5">
            <span className="flex shrink-0 text-warning">
                <LuMailWarning className="size-5" aria-hidden="true" />
            </span>
            <div className="flex flex-col gap-2">
                <h1 className="text-2xl font-semibold tracking-tight text-foreground">{t("verifyRequired.title")}</h1>
                <p className="text-sm leading-relaxed text-muted-foreground">
                    {t("verifyRequired.graceEnded", { date: formatDate(me.verify_lock_at || session.verifyLockAt), email: maskEmail(me.email) })}
                    {me.purge_after && ` ${t("verifyRequired.purgeNotice", { date: formatDate(me.purge_after) })}`}
                </p>
                <p className="text-sm text-muted-foreground" role="status">{message}</p>
            </div>

            <div className="flex flex-wrap gap-2">
                <Button onClick={handleResend} disabled={sending || cooldown > 0}>
                    {sending && <Spinner />}
                    {cooldown > 0 ? t("banner.resendIn", { seconds: cooldown }) : t("banner.resend")}
                </Button>
                <Button variant="outline" onClick={() => setEditing((v) => !v)} aria-expanded={editing}>
                    {t("banner.changeEmail")}
                </Button>
                <Button variant="ghost" onClick={handleSignOut} disabled={logoutMutation.isPending}>
                    {logoutMutation.isPending ? t("verifyRequired.signingOut") : t("verifyRequired.signOut")}
                </Button>
            </div>

            {editing && (
                <form onSubmit={handleChangeEmail} className="flex w-full flex-col gap-2" noValidate>
                    <Label htmlFor="verify-required-email">{t("verifyRequired.newEmail")}</Label>
                    <Input
                        id="verify-required-email"
                        type="email"
                        autoComplete="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        aria-invalid={Boolean(emailError)}
                        aria-describedby={emailError ? "verify-required-email-error" : undefined}
                    />
                    {emailError && <p id="verify-required-email-error" className="text-sm text-destructive" role="alert">{emailError}</p>}
                    {hasPassword ? (
                        <>
                            <Label htmlFor="verify-required-password">{t("verifyRequired.currentPassword")}</Label>
                            <div className="flex w-full gap-2">
                                <Input
                                    id="verify-required-password"
                                    type="password"
                                    autoComplete="current-password"
                                    value={password}
                                    onChange={(e) => { setPassword(e.target.value); setPasswordError(null) }}
                                    aria-invalid={Boolean(passwordError)}
                                    aria-describedby={passwordError ? "verify-required-password-error" : undefined}
                                />
                                <Button type="submit" disabled={saving}>
                                    {saving && <Spinner />}
                                    {tc("save")}
                                </Button>
                            </div>
                            {passwordError && <p id="verify-required-password-error" className="text-sm text-destructive" role="alert">{passwordError}</p>}
                        </>
                    ) : (
                        <>
                            <p className="text-sm text-muted-foreground">{t("verifyRequired.recentSignIn")}</p>
                            <Button type="submit" disabled={saving} className="self-start">
                                {saving && <Spinner />}
                                {tc("save")}
                            </Button>
                        </>
                    )}
                </form>
            )}
        </section>
    )
}

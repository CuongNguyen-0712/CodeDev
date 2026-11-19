'use client'
import { useEffect, useRef, useState } from "react"
import { useTranslations } from "next-intl"
import { Link } from "@/i18n/navigation"
import { useSession } from "next-auth/react"
import { useQueryClient } from "@tanstack/react-query"

import { authClient } from "@/clients/auth.client"
import { userKeys } from "@/keys/user.keys"
import { isVerifyLocked } from "@/lib/verifyLock"

import { Button } from "@/components/shadcn/button"
import { Spinner } from "@/components/shadcn/spinner"

import { LuCircleAlert, LuCircleCheck, LuMailCheck } from "react-icons/lu"

// The `auth.verifyEmail.<copy>` message group of each state and whether it is a success.
const COPY = {
    verified: { copy: "verified", ok: true },
    already_verified: { copy: "alreadyVerified", ok: true },
    expired: { copy: "expired", ok: false },
    invalid: { copy: "invalid", ok: false },
}

/** /auth/verify-email?token=… (docs/email-verification-plan.md 4B and 6.5). */
export default function VerifyEmail() {
    const t = useTranslations("auth")
    const { data: session, status: sessionStatus, update } = useSession()
    const queryClient = useQueryClient()
    const [state, setState] = useState("verifying")
    const [resend, setResend] = useState(null)
    const started = useRef(false)

    useEffect(() => {
        if (started.current) return
        started.current = true

        const token = new URLSearchParams(window.location.search).get("token")
        // Keep the token out of history, screenshots and any later Referer.
        window.history.replaceState(null, "", window.location.pathname)

        const request = token ? authClient.verifyEmail(token) : Promise.resolve(null)
        request
            .then((res) => setState(res?.data?.status || "invalid"))
            .catch((err) => setState(err?.data?.data?.status || "invalid"))
            .finally(() => queryClient.invalidateQueries({ queryKey: userKeys.me() }))
    }, [queryClient])

    // A locked session (plan 12.3) in this browser re-reads its claim, so "Continue" opens /home.
    const ok = state === "verified" || state === "already_verified"
    const locked = isVerifyLocked(session)
    useEffect(() => {
        if (ok && locked) update()
    }, [ok, locked, update])

    const handleResend = async () => {
        setResend("sending")
        try {
            await authClient.resendVerification()
            setResend("sent")
        } catch (err) {
            setResend(err?.message || t("sendFailed"))
        }
    }

    if (state === "verifying") {
        return (
            <section className="flex flex-col items-center gap-3 py-16 text-muted-foreground" aria-busy="true">
                <Spinner />
                <p className="text-sm">{t("verifyEmail.verifying")}</p>
            </section>
        )
    }

    const copy = COPY[state] || COPY.invalid
    const signedIn = sessionStatus === "authenticated"
    const Icon = copy.ok ? LuCircleCheck : LuCircleAlert

    return (
        <section className="flex w-full max-w-md flex-col items-start gap-5">
            <span className={copy.ok
                ? "flex shrink-0 text-success"
                : "flex shrink-0 text-destructive"}>
                <Icon className="size-5" aria-hidden="true" />
            </span>
            <div className="flex flex-col gap-2">
                <h1 className="text-2xl font-semibold tracking-tight text-foreground">{t(`verifyEmail.${copy.copy}.title`)}</h1>
                <p className="text-sm leading-relaxed text-muted-foreground">{t(`verifyEmail.${copy.copy}.desc`)}</p>
            </div>

            {copy.ok ? (
                <Button asChild>
                    <Link href={signedIn ? "/home" : "/auth"}>{signedIn ? t("verifyEmail.continueLearning") : t("signIn")}</Link>
                </Button>
            ) : signedIn ? (
                <div className="flex flex-col gap-2">
                    <Button onClick={handleResend} disabled={resend === "sending" || resend === "sent"}>
                        {resend === "sending" ? <Spinner /> : <LuMailCheck />}
                        {resend === "sent" ? t("sentCheckInbox") : t("verifyEmail.sendNew")}
                    </Button>
                    {resend && !["sending", "sent"].includes(resend) && (
                        <p className="text-sm text-destructive" role="alert">{resend}</p>
                    )}
                </div>
            ) : (
                <Button asChild>
                    <Link href="/auth">{t("verifyEmail.signInForNew")}</Link>
                </Button>
            )}
        </section>
    )
}

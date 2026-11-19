'use client'
import { useState } from "react"
import { useTranslations } from "next-intl"
import { Link } from "@/i18n/navigation"
import { useRouter } from "@/i18n/navigation"
import { useQuery } from "@tanstack/react-query"

import { authClient } from "@/clients/auth.client"

import { Button } from "@/components/shadcn/button"
import { Spinner } from "@/components/shadcn/spinner"

import { LuMailCheck } from "react-icons/lu"

const PROVIDER_LABEL = { github: "GitHub", google: "Google" }

/**
 * /auth/link: a GitHub / Google sign-in found an existing account with the same email (pending
 * OAuth claim, docs/email-verification-plan.md 11.1 / 11.3 B). The confirmation link went out from
 * the OAuth callback; this page only says where, and offers Resend / Cancel.
 */
export default function LinkAccount() {
    const t = useTranslations("auth")
    const tc = useTranslations("common")
    const router = useRouter()
    const [resend, setResend] = useState(null)

    const { data, isPending: loading, isError } = useQuery({
        queryKey: ["auth", "pending-link"],
        queryFn: () => authClient.getPendingLink(),
        retry: false,
        staleTime: Infinity,
    })
    const link = data?.data
    const provider = PROVIDER_LABEL[link?.provider] || t("linkAccount.yourAccount")

    const handleResend = async () => {
        setResend("sending")
        try {
            await authClient.emailPendingLink()
            setResend("sent")
        } catch (err) {
            setResend(err?.status === 404 ? t("linkAccount.requestExpired") : err?.message || t("sendFailed"))
        }
    }

    const handleCancel = async () => {
        await authClient.cancelPendingLink().catch(() => { })
        router.push("/auth")
    }

    if (loading) {
        return (
            <div className="flex justify-center py-16" aria-busy="true">
                <Spinner />
            </div>
        )
    }

    if (isError || !link) {
        return (
            <section className="flex w-full max-w-md flex-col gap-4">
                <h1 className="text-2xl font-semibold tracking-tight text-foreground">{t("linkAccount.expiredTitle")}</h1>
                <p className="text-sm text-muted-foreground">
                    {t("linkAccount.expiredDesc")}
                </p>
                <Button asChild className="self-start">
                    <Link href="/auth">{t("backToSignIn")}</Link>
                </Button>
            </section>
        )
    }

    return (
        <section className="flex w-full max-w-md flex-col items-start gap-5">
            <span className="text-primary-ink">
                <LuMailCheck className="size-6" aria-hidden="true" />
            </span>
            <div className="flex flex-col gap-2">
                <h1 className="text-2xl font-semibold tracking-tight text-foreground">{t("linkAccount.checkInbox")}</h1>
                <p className="text-sm leading-relaxed text-muted-foreground">
                    {t("linkAccount.body", { email: link.email, username: link.username, provider, claim: link.mode === "claim" ? "yes" : "no" })}
                </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
                <Button onClick={handleResend} disabled={resend === "sending" || resend === "sent"}>
                    {resend === "sending" && <Spinner />}
                    {resend === "sent" ? t("sentCheckInbox") : t("linkAccount.resend")}
                </Button>
                <Button type="button" variant="ghost" onClick={handleCancel}>
                    {tc("cancel")}
                </Button>
            </div>
            {resend && !["sending", "sent"].includes(resend) && (
                <p className="text-sm text-destructive" role="alert">{resend}</p>
            )}
        </section>
    )
}

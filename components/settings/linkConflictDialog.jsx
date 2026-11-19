'use client';

import { useId, useState } from "react";
import { signIn, signOut, useSession } from "next-auth/react";
import { useFormatter, useTranslations } from "next-intl";

import { userClient } from "@/clients/user.client";
import { useLogOut } from "@/mutations/auth.mutation";
import { HOME_PATH, localizeTarget } from "@/lib/authNavigation";

import {
    AlertDialog,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from "@/components/shadcn/alert-dialog";
import { Button } from "@/components/shadcn/button";
import { Field, FieldError, FieldLabel } from "@/components/shadcn/field";
import { Input } from "@/components/shadcn/input";
import { Spinner } from "@/components/shadcn/spinner";

const LABEL = { github: "GitHub", google: "Google" }; // i18n-ignore: brand

/**
 * Connect from an unverified account hit a provider account of another user, @owner
 * (docs/email-verification-plan.md 12.4): keep learning there, optionally deleting this account
 * first, or stay. Nothing is merged. `conflict` comes from GET /api/user/delete-unverified.
 */
export default function LinkConflictDialog({ conflict, onClose }) {
    const t = useTranslations("settings.conflict");
    const format = useFormatter();
    const id = useId();
    const { data: session } = useSession();
    const logout = useLogOut();
    const [step, setStep] = useState("choose");
    const [confirm, setConfirm] = useState("");
    const [error, setError] = useState("");
    const [busy, setBusy] = useState(null);

    const label = LABEL[conflict.provider] || t("providerFallback");
    const username = session?.user?.username || "";
    const owner = conflict.ownerUsername;
    // An ordinary sign-in with that provider account lands in its owner's account.
    const continueWithProvider = () => signIn(conflict.provider, { callbackUrl: localizeTarget(HOME_PATH) });

    const handleSwitch = async () => {
        setBusy("switch");
        // useLogOut clears the local session even when the server call fails.
        await logout.mutateAsync().catch(() => { });
        await continueWithProvider();
    };

    const handleDelete = async () => {
        if (confirm.trim() !== username) {
            setError(t("typeError", { username }));
            return;
        }
        setBusy("delete");
        setError("");
        try {
            await userClient.deleteUnverified(confirm.trim());
        } catch (err) {
            setBusy(null);
            setError(err?.message || t("deleteFailed"));
            return;
        }
        // The server already ended every session of the deleted account.
        await signOut({ redirect: false }).catch(() => { });
        await continueWithProvider();
    };

    return (
        <AlertDialog open onOpenChange={(open) => { if (!open && !busy) onClose(); }}>
            <AlertDialogContent>
                {step === "choose" ? (
                    <>
                        <AlertDialogHeader>
                            <AlertDialogTitle>{t("title", { provider: label, owner })}</AlertDialogTitle>
                            <AlertDialogDescription>
                                {conflict.deletable && conflict.purgeAfter
                                    ? t("descriptionPurge", { owner, username, date: format.dateTime(new Date(conflict.purgeAfter), { day: "numeric", month: "short", year: "numeric" }) })
                                    : t("description", { owner, username })}
                            </AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter className="sm:flex-wrap">
                            <AlertDialogCancel disabled={Boolean(busy)}>{t("stay")}</AlertDialogCancel>
                            {conflict.deletable && (
                                <Button variant="outline" disabled={Boolean(busy)} onClick={() => setStep("confirm")}>
                                    {t("deleteSwitch", { username })}
                                </Button>
                            )}
                            <Button disabled={Boolean(busy)} onClick={handleSwitch}>
                                {busy === "switch" && <Spinner />}
                                {t("switch", { owner })}
                            </Button>
                        </AlertDialogFooter>
                    </>
                ) : (
                    <>
                        <AlertDialogHeader>
                            <AlertDialogTitle>{t("confirmTitle", { username })}</AlertDialogTitle>
                            <AlertDialogDescription>
                                {t("confirmDescription", { owner, provider: label })}
                            </AlertDialogDescription>
                        </AlertDialogHeader>
                        <Field data-invalid={Boolean(error) || undefined}>
                            <FieldLabel htmlFor={`${id}-confirm`}>{t("typeToConfirm", { username })}</FieldLabel>
                            <Input
                                id={`${id}-confirm`}
                                value={confirm}
                                onChange={(event) => { setConfirm(event.target.value); if (error) setError(""); }}
                                aria-invalid={Boolean(error) || undefined}
                                aria-describedby={error ? `${id}-error` : undefined}
                                autoComplete="off"
                                autoFocus
                            />
                            {error && <FieldError id={`${id}-error`}>{error}</FieldError>}
                        </Field>
                        <AlertDialogFooter>
                            <Button variant="ghost" disabled={Boolean(busy)} onClick={() => { setStep("choose"); setError(""); }}>{t("back")}</Button>
                            <Button variant="destructive" disabled={Boolean(busy)} onClick={handleDelete}>
                                {busy === "delete" && <Spinner />}
                                {t("confirm")}
                            </Button>
                        </AlertDialogFooter>
                    </>
                )}
            </AlertDialogContent>
        </AlertDialog>
    );
}

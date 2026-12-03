'use client';

import { useId, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useSession } from "next-auth/react";
import { useTranslations } from "next-intl";

import { authClient } from "@/clients/auth.client";
import { userClient } from "@/clients/user.client";
import { userQueries } from "@/queries/user.query";
import { markSigningOut } from "@/lib/authSignal";
import { LANDING_PATH, leaveSignedOut } from "@/lib/authNavigation";

import { ErrorReload } from "@/components/ui/error";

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
import { Skeleton } from "@/components/shadcn/skeleton";
import { Spinner } from "@/components/shadcn/spinner";

import { LuTrash2 } from "react-icons/lu";

/**
 * Settings > Delete account (audit B5-1): POST /api/user/delete-account with the username typed and, when the
 * account has one, the current password. The server anonymizes the account and ends every session; this then
 * signs out to the landing page.
 */
function DeleteAccountDialog({ hasPassword, onClose }) {
    const t = useTranslations("settings.deleteAccount");
    const id = useId();
    const { data: session } = useSession();
    const username = session?.user?.username || "";

    const [password, setPassword] = useState("");
    const [confirm, setConfirm] = useState("");
    const [errors, setErrors] = useState({});
    const [busy, setBusy] = useState(false);
    const queryClient = useQueryClient();
    const sessionId = session?.user?.sessionId;

    const handleDelete = async () => {
        const next = {};
        if (hasPassword && !password) next.password = t("passwordRequired");
        if (confirm.trim() !== username) next.confirm = t("typeError", { username });
        setErrors(next);
        if (Object.keys(next).length) return;

        setBusy(true);
        // The server ends every session of the account: without this flag the session watcher takes that for a
        // remote revocation and opens the "Session ended" error page.
        markSigningOut();
        try {
            await userClient.deleteAccount({ confirm: confirm.trim(), password: hasPassword ? password : undefined });
        } catch (err) {
            markSigningOut(false);
            setBusy(false);
            const message = err?.message || t("failed");
            // The server's code; apiClient's `code` can be axios' own (ERR_BAD_REQUEST).
            const code = err?.data?.code ?? err?.code;
            const field = { CONFIRMATION_REQUIRED: "confirm", INVALID_CREDENTIALS: "password" }[code] || "form";
            setErrors({ [field]: code === "LAST_SUPER_ADMIN" ? t("lastSuperAdmin") : message });
            return;
        }
        // The server already ended every session: clear this tab's cookies (as the session watcher does), then leave.
        await authClient.clearEndedSession(sessionId);
        leaveSignedOut(queryClient, { target: LANDING_PATH, sessionId, userId: session?.user?.id });
    };

    const clear = (key) => { if (errors[key] || errors.form) setErrors({}); };

    return (
        <AlertDialog open onOpenChange={(open) => { if (!open && !busy) onClose(); }}>
            <AlertDialogContent>
                <AlertDialogHeader>
                    <AlertDialogTitle>{t("title", { username })}</AlertDialogTitle>
                    <AlertDialogDescription>{t("description")}</AlertDialogDescription>
                </AlertDialogHeader>
                {hasPassword ? (
                    <Field data-invalid={Boolean(errors.password) || undefined}>
                        <FieldLabel htmlFor={`${id}-password`}>{t("password")}</FieldLabel>
                        <Input
                            id={`${id}-password`}
                            type="password"
                            value={password}
                            onChange={(event) => { setPassword(event.target.value); clear("password"); }}
                            aria-invalid={Boolean(errors.password) || undefined}
                            aria-describedby={errors.password ? `${id}-password-error` : undefined}
                            autoComplete="current-password"
                            autoFocus
                        />
                        {errors.password && <FieldError id={`${id}-password-error`}>{errors.password}</FieldError>}
                    </Field>
                ) : (
                    <p className="text-sm text-muted-foreground">{t("recentSignIn")}</p>
                )}
                <Field data-invalid={Boolean(errors.confirm) || undefined}>
                    <FieldLabel htmlFor={`${id}-confirm`}>{t("typeToConfirm", { username })}</FieldLabel>
                    <Input
                        id={`${id}-confirm`}
                        value={confirm}
                        onChange={(event) => { setConfirm(event.target.value); clear("confirm"); }}
                        aria-invalid={Boolean(errors.confirm) || undefined}
                        aria-describedby={errors.confirm ? `${id}-confirm-error` : undefined}
                        autoComplete="off"
                        autoFocus={!hasPassword}
                    />
                    {errors.confirm && <FieldError id={`${id}-confirm-error`}>{errors.confirm}</FieldError>}
                </Field>
                {errors.form && <FieldError>{errors.form}</FieldError>}
                <AlertDialogFooter>
                    <AlertDialogCancel disabled={busy}>{t("cancel")}</AlertDialogCancel>
                    <Button variant="destructive" disabled={busy} onClick={handleDelete}>
                        {busy && <Spinner />}
                        {t("confirm")}
                    </Button>
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialog>
    );
}

export default function DeleteAccountSection() {
    const t = useTranslations("settings.deleteAccount");
    const { status } = useSession();
    const { data, isLoading, isError, error, refetch } = useQuery(userQueries.signInMethods(status));
    const [open, setOpen] = useState(false);

    if (isLoading) {
        return (
            <div className="p-4" role="status" aria-busy="true" aria-label={t("loading")}>
                <Skeleton className="h-4 w-64 max-w-full" />
            </div>
        );
    }

    if (isError) {
        return (
            <div className="p-4">
                <ErrorReload data={error} refetch={refetch} title={t("loadError")} />
            </div>
        );
    }

    return (
        <div className="flex flex-col-reverse gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-xs text-muted-foreground">{t("hint")}</p>
            <Button type="button" variant="destructive" size="sm" onClick={() => setOpen(true)}>
                <LuTrash2 aria-hidden="true" />
                {t("open")}
            </Button>
            {open && <DeleteAccountDialog hasPassword={Boolean(data?.password)} onClose={() => setOpen(false)} />}
        </div>
    );
}

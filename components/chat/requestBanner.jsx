'use client'

import { useState } from "react";
import { useTranslations } from "next-intl";
import { useRouter } from "@/i18n/navigation";

import { useApp } from "@/contexts/appContext";
import { useBlockUser, useRespondRequest } from "@/mutations/chat.mutation";

import {
    AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
    AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/shadcn/alert-dialog";
import { Button } from "@/components/shadcn/button";
import { Spinner } from "@/components/shadcn/spinner";

// `fallback` is the translated "Something went wrong" line; a server message wins when there is one.
export const failAlert = (showAlert, fallback) => (error) => showAlert(error?.status || 500, error?.message || fallback);

/**
 * Confirms blocking `name`, then blocks `userId` and leaves for /messages. Used by the banner and the header menu.
 * From the banner, `declineId` (the request's conversation) is declined after the block, so it leaves Requests.
 */
export function BlockDialog({ open, onOpenChange, name, userId, declineId }) {
    const t = useTranslations("chat");
    const router = useRouter();
    const { showAlert } = useApp();
    const block = useBlockUser();
    const respond = useRespondRequest();
    const busy = block.isPending || respond.isPending;
    const confirm = async () => {
        try {
            await block.mutateAsync(userId);
            if (declineId) await respond.mutateAsync({ conversationId: declineId, accept: false });
            showAlert(200, t("request.blocked", { name }));
            router.replace("/messages");
        } catch (error) {
            failAlert(showAlert, t("somethingWrong"))(error);
        }
    };

    return (
        <AlertDialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
            <AlertDialogContent>
                <AlertDialogHeader>
                    <AlertDialogTitle>{t("request.blockTitle", { name })}</AlertDialogTitle>
                    <AlertDialogDescription>
                        {t("request.blockBody")}
                    </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                    <AlertDialogCancel disabled={busy}>{t("cancel")}</AlertDialogCancel>
                    <AlertDialogAction variant="destructive" disabled={busy} onClick={confirm}>
                        {busy && <Spinner />}
                        {t("request.block")}
                    </AlertDialogAction>
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialog>
    );
}

/** Shown to a member whose own state is pending: accept, decline or block the person writing. */
export default function RequestBanner({ conversationId, name, otherId }) {
    const t = useTranslations("chat");
    const router = useRouter();
    const { showAlert } = useApp();
    const respond = useRespondRequest();
    const [blocking, setBlocking] = useState(false);

    // A declined conversation is hidden from this member, so leave it.
    const answer = (accept) => respond.mutate({ conversationId, accept }, {
        onSuccess: () => { if (!accept) router.replace("/messages"); },
        onError: failAlert(showAlert, t("somethingWrong")),
    });

    return (
        <div role="region" aria-label={t("request.region")} className="flex flex-col gap-2 rounded-lg border border-primary/20 bg-primary-soft px-4 py-3 text-sm text-primary-soft-foreground sm:flex-row sm:items-center sm:justify-between">
            <p>{t.rich("request.wants", { name, b: (chunks) => <span className="font-medium">{chunks}</span> })}</p>
            <div className="flex flex-wrap gap-2">
                <Button size="sm" onClick={() => answer(true)} disabled={respond.isPending}>
                    {respond.isPending && respond.variables?.accept && <Spinner />}
                    {t("request.accept")}
                </Button>
                {/* Outline buttons read as buttons on the soft band: page-coloured surface, ink of their own (the band's violet would wash them out). */}
                <Button size="sm" variant="outline" className="border-border text-foreground" onClick={() => answer(false)} disabled={respond.isPending}>
                    {respond.isPending && respond.variables?.accept === false && <Spinner />}
                    {t("request.decline")}
                </Button>
                {otherId && (
                    <Button size="sm" variant="outline" className="border-destructive/40 text-destructive hover:bg-destructive/10 hover:text-destructive dark:hover:bg-destructive/15" disabled={respond.isPending} onClick={() => setBlocking(true)}>
                        {t("request.block")}
                    </Button>
                )}
            </div>
            {otherId && <BlockDialog open={blocking} onOpenChange={setBlocking} name={name} userId={otherId} declineId={conversationId} />}
        </div>
    );
}

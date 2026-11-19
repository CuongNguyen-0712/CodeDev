'use client';

import { useState } from "react";
import { useTranslations } from "next-intl";

import { useApp } from "@/contexts/appContext";
import { useFriendAction } from "@/mutations/friend.mutation";
import { failAlert } from "@/components/chat/requestBanner";

import {
    AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
    AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/shadcn/alert-dialog";
import { Button } from "@/components/shadcn/button";
import { Spinner } from "@/components/shadcn/spinner";

import { LuCheck, LuClock, LuUserPlus, LuX } from "react-icons/lu";

/**
 * The friend control for one person, by my `friendship` with them: Add friend, Requested (cancel after a
 * confirm), Accept + Decline, or nothing once we are friends. `invitation`: shown in the Invitations lists, where
 * the row leaves after an answer (so the answer is toasted) and a sent request reads Cancel instead of Requested.
 */
export default function FriendButton({ user, friendship, invitation = false }) {
    const t = useTranslations("contact");
    const { showAlert } = useApp();
    const { send, respond, cancel } = useFriendAction();
    const [confirming, setConfirming] = useState(false);
    // One write at a time per person: a second one would race the first on the server.
    const busy = send.isPending || respond.isPending || cancel.isPending;
    const name = user.username;

    // mutateAsync: an optimistic change can unmount this row before the answer comes back.
    const run = (mutation, input, done) => mutation.mutateAsync(input).then(
        () => { if (invitation && done) showAlert(200, done); },
        failAlert(showAlert, t("somethingWrong")),
    );

    if (friendship === 'friends') return null;

    if (friendship === 'received') {
        const answering = respond.isPending && respond.variables?.accept;
        return (
            <>
                <Button size="sm" disabled={busy} onClick={() => run(respond, { userId: user.id, accept: true }, t("button.nowFriends", { name }))} aria-label={t("button.acceptAria", { name })}>
                    {answering ? <Spinner /> : <LuCheck aria-hidden="true" />}
                    <span className="max-sm:sr-only">{t("button.accept")}</span>
                </Button>
                <Button variant="outline" size="sm" disabled={busy} onClick={() => run(respond, { userId: user.id, accept: false }, t("button.declined", { name }))} aria-label={t("button.declineAria", { name })}>
                    {respond.isPending && !answering ? <Spinner /> : <LuX aria-hidden="true" />}
                    <span className="max-sm:sr-only">{t("button.decline")}</span>
                </Button>
            </>
        );
    }

    if (friendship === 'sent') {
        const [label, Icon, aria] = invitation
            ? [t("button.cancel"), LuX, t("button.cancelAria", { name })]
            : [t("button.requested"), LuClock, t("button.requestedAria", { name })];
        return (
            <>
                <Button variant="outline" size="sm" disabled={busy} onClick={() => setConfirming(true)} aria-label={aria}>
                    {busy ? <Spinner /> : <Icon aria-hidden="true" />}
                    <span className="max-sm:sr-only">{label}</span>
                </Button>
                <AlertDialog open={confirming} onOpenChange={(next) => !cancel.isPending && setConfirming(next)}>
                    <AlertDialogContent>
                        <AlertDialogHeader>
                            <AlertDialogTitle>{t("button.cancelTitle", { name })}</AlertDialogTitle>
                            <AlertDialogDescription>
                                {t("button.cancelBody", { name })}
                            </AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                            <AlertDialogCancel disabled={cancel.isPending}>{t("button.keep")}</AlertDialogCancel>
                            <AlertDialogAction disabled={cancel.isPending} onClick={() => run(cancel, user.id, t("button.cancelled", { name }))}>
                                {cancel.isPending && <Spinner />}
                                {t("button.cancelRequest")}
                            </AlertDialogAction>
                        </AlertDialogFooter>
                    </AlertDialogContent>
                </AlertDialog>
            </>
        );
    }

    return (
        <Button size="sm" disabled={busy} onClick={() => run(send, user.id)} aria-label={t("button.addAria", { name })}>
            {busy ? <Spinner /> : <LuUserPlus aria-hidden="true" />}
            <span className="max-sm:sr-only">{t("button.add")}</span>
        </Button>
    );
}

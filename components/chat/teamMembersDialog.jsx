'use client'

import { useState } from "react";
import { useTranslations } from "next-intl";
import { useSession } from "next-auth/react";
import { useQuery } from "@tanstack/react-query";

import { useApp } from "@/contexts/appContext";
import { useTeamAction } from "@/mutations/team.mutation";
import { teamQueries } from "@/queries/team.query";

import { failAlert } from "@/components/chat/requestBanner";
import UserAvatar from "@/components/chat/userAvatar";
import { ErrorReload } from "@/components/ui/error";

import {
    AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
    AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/shadcn/alert-dialog";
import { Badge } from "@/components/shadcn/badge";
import { Button } from "@/components/shadcn/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/shadcn/dialog";
import { Skeleton } from "@/components/shadcn/skeleton";
import { Spinner } from "@/components/shadcn/spinner";

import { LuUserMinus } from "react-icons/lu";

const LIST = "m-0 list-none divide-y overflow-hidden rounded-lg border p-0";

function RemoveDialog({ open, target, onOpenChange, teamId }) {
    const t = useTranslations("chat");
    const { showAlert } = useApp();
    const { remove } = useTeamAction();
    const busy = remove.isPending;
    const name = target?.username;
    const confirm = () => remove.mutateAsync({ teamId, userId: target.id }).then(
        () => showAlert(200, target.role === "invited" ? t("team.withdrawn", { name }) : t("team.removed", { name })),
        failAlert(showAlert, t("somethingWrong")),
    );

    return (
        <AlertDialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
            <AlertDialogContent>
                <AlertDialogHeader>
                    <AlertDialogTitle>{t("team.removeTitle", { name })}</AlertDialogTitle>
                    <AlertDialogDescription>
                        {target?.role === "invited"
                            ? t("team.removeInvited", { name })
                            : t("team.removeMember", { name })}
                    </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                    <AlertDialogCancel disabled={busy}>{t("cancel")}</AlertDialogCancel>
                    <AlertDialogAction variant="destructive" disabled={busy} onClick={confirm}>
                        {busy && <Spinner />}
                        {t("team.remove")}
                    </AlertDialogAction>
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialog>
    );
}

/** Loading rows of the team dialogs (Members, Invite friends). */
export function MembersSkeleton() {
    return (
        <ul className={LIST} aria-busy="true">
            {Array.from({ length: 3 }, (_, index) => (
                <li key={index} className="flex items-center gap-3 px-4 py-3" aria-hidden="true">
                    <Skeleton className="size-9 rounded-full" />
                    <Skeleton className="h-4 w-32" />
                </li>
            ))}
        </ul>
    );
}

function MemberRows({ teamId }) {
    const t = useTranslations("chat");
    const { data: session, status } = useSession();
    const query = useQuery(teamQueries.members(status, teamId));
    // The target outlives the open flag, so the closing dialog keeps its words.
    const [removing, setRemoving] = useState(null);
    const [confirming, setConfirming] = useState(false);

    if (query.isPending) return <MembersSkeleton />;
    if (query.isError) return <ErrorReload data={query.error} refetch={() => query.refetch()} compact title={t("team.loadMembersError")} />;

    const items = query.data.items;
    const isHost = items.some((m) => m.role === "host" && m.id === session?.user?.id);
    return (
        <>
            <ul className={LIST}>
                {items.map((member) => (
                    <li key={member.id} className="flex items-center gap-3 px-4 py-3">
                        <UserAvatar name={member.username} image={member.image} />
                        <div className="min-w-0 flex-1">
                            <p className="m-0 truncate text-sm font-medium text-foreground">{member.username}</p>
                            <p className="m-0 truncate text-xs text-muted-foreground">
                                {member.nickname && member.nickname !== "None" ? member.nickname : t("noNickname")}
                            </p>
                        </div>
                        {member.role === "host" && <Badge variant="secondary">{t("team.host")}</Badge>}
                        {member.role === "invited" && <Badge variant="outline">{t("team.invited")}</Badge>}
                        {isHost && member.role !== "host" && (
                            <Button variant="ghost" size="sm" aria-label={t("team.removeFromTeam", { name: member.username })} onClick={() => { setRemoving(member); setConfirming(true); }}>
                                <LuUserMinus aria-hidden="true" />
                                <span className="max-sm:sr-only">{t("team.remove")}</span>
                            </Button>
                        )}
                    </li>
                ))}
            </ul>
            <RemoveDialog open={confirming} target={removing} onOpenChange={setConfirming} teamId={teamId} />
        </>
    );
}

/** Members in join order (`title` is the menu's "Members (n/5)" label): the host and invited are labelled; the host can remove anyone else, after a confirmation. */
export default function TeamMembersDialog({ open, onOpenChange, teamId, title }) {
    const t = useTranslations("chat.team");
    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="sm:max-w-md">
                <DialogHeader>
                    <DialogTitle>{title}</DialogTitle>
                    <DialogDescription>{t("inOrder")}</DialogDescription>
                </DialogHeader>
                {open && <MemberRows teamId={teamId} />}
            </DialogContent>
        </Dialog>
    );
}

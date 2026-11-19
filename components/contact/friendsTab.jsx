'use client';

import { useState } from "react";
import { useTranslations } from "next-intl";
import { useSession } from "next-auth/react";
import { useInfiniteQuery } from "@tanstack/react-query";

import { friendQueries } from "@/queries/friend.query";
import { useFriendAction } from "@/mutations/friend.mutation";
import { useApp } from "@/contexts/appContext";
import { failAlert } from "@/components/chat/requestBanner";
import SearchBar from "@/components/ui/searchBar";
import { PeopleEmpty, PersonList, PersonRow, PersonSkeletonWithActions } from "./personRow";

import {
    AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
    AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/shadcn/alert-dialog";
import { Button } from "@/components/shadcn/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/shadcn/dropdown-menu";
import { Spinner } from "@/components/shadcn/spinner";

import { LuEllipsis, LuUserMinus, LuUsers } from "react-icons/lu";

function FriendMenu({ user, name }) {
    const t = useTranslations("contact");
    const { showAlert } = useApp();
    const { remove } = useFriendAction();
    const [confirming, setConfirming] = useState(false);
    const busy = remove.isPending;

    // mutateAsync: the optimistic change removes this row before the answer comes back.
    const unfriend = () => remove.mutateAsync(user.id).then(
        () => showAlert(200, t("friends.noLonger", { name })),
        failAlert(showAlert, t("somethingWrong")),
    );

    return (
        <>
            <DropdownMenu>
                <DropdownMenuTrigger asChild>
                    <Button size="icon-sm" variant="ghost" className="text-muted-foreground data-[state=open]:bg-accent" aria-label={t("friends.moreActions", { name })}>
                        <LuEllipsis />
                    </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-56">
                    <DropdownMenuItem variant="destructive" onSelect={() => setConfirming(true)}><LuUserMinus />{t("friends.unfriend")}</DropdownMenuItem>
                </DropdownMenuContent>
            </DropdownMenu>
            <AlertDialog open={confirming} onOpenChange={(next) => !busy && setConfirming(next)}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>{t("friends.unfriendTitle", { name })}</AlertDialogTitle>
                        <AlertDialogDescription>
                            {t("friends.unfriendBody", { name })}
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel disabled={busy}>{t("friends.cancel")}</AlertDialogCancel>
                        <AlertDialogAction variant="destructive" disabled={busy} onClick={unfriend}>
                            {busy && <Spinner />}
                            {t("friends.unfriend")}
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </>
    );
}

/**
 * Friends tab: search by name (server side) and an infinite list; each row has Message and a menu with Unfriend.
 * shortcut: rows are not virtualised (pages of 20); virtualise if someone has more than ~1,000 friends.
 */
export default function FriendsTab({ viewerId }) {
    const t = useTranslations("contact.friends");
    const { status } = useSession();
    const [search, setSearch] = useState('');
    const isAuthed = !!viewerId || status === 'authenticated';
    const query = useInfiniteQuery(friendQueries.list(isAuthed ? 'authenticated' : status, search));
    const hasQuery = search.trim().length > 0;

    return (
        <section aria-label={t("label")} className="flex flex-col gap-3">
            <SearchBar placeholder={t("searchPlaceholder")} search={search} setSearch={setSearch} pending={query.isLoading} isFilter={false} />
            <PersonList
                query={query}
                noun="friends"
                skeleton={PersonSkeletonWithActions}
                errorTitle={t("errorTitle")}
                empty={hasQuery ? (
                    <PeopleEmpty icon={LuUsers} title={t("noMatch")} description={t("noMatchBody")}>
                        <Button variant="outline" size="sm" onClick={() => setSearch('')}>{t("clear")}</Button>
                    </PeopleEmpty>
                ) : (
                    <PeopleEmpty icon={LuUsers} title={t("none")} description={t("noneBody")} />
                )}
                renderRow={(item, index) => (
                    <PersonRow key={item.id} item={item} index={index} viewerId={viewerId} actions={<FriendMenu user={item} name={item.username} />} />
                )}
            />
        </section>
    );
}

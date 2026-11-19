'use client';

import { useTranslations } from "next-intl";
import { useSession } from "next-auth/react";
import { useInfiniteQuery } from "@tanstack/react-query";

import { useApp } from "@/contexts/appContext";
import { friendQueries } from "@/queries/friend.query";
import { teamQueries } from "@/queries/team.query";
import { useTeamAction } from "@/mutations/team.mutation";
import { failAlert } from "@/components/chat/requestBanner";
import TeamAvatar from "@/components/chat/teamAvatar";
import FriendButton from "./friendButton";
import { PeopleEmpty, PersonList, PersonRow, PersonSkeletonWithActions } from "./personRow";

import { Button } from "@/components/shadcn/button";
import { Spinner } from "@/components/shadcn/spinner";

import { LuCheck, LuInbox, LuSend, LuUsers, LuX } from "react-icons/lu";

// Icons by direction; the text keys are `${direction}Title`, `${direction}None` and `${direction}NoneBody` under contact.invitations.
const SECTIONS = { received: LuInbox, sent: LuSend };

function Section({ direction, viewerId }) {
    const t = useTranslations("contact.invitations");
    const { status } = useSession();
    const isAuthed = !!viewerId || status === 'authenticated';
    const query = useInfiniteQuery(friendQueries.invitations(isAuthed ? 'authenticated' : status, direction));
    const Icon = SECTIONS[direction];
    const headingId = `invitations-${direction}-heading`;

    return (
        <section aria-labelledby={headingId} className="flex flex-col gap-3">
            <h2 id={headingId} className="flex min-h-8 items-center gap-2 text-sm font-medium text-foreground">
                <Icon className="size-4 text-muted-foreground" aria-hidden="true" />
                {t(`${direction}Title`)}
            </h2>
            <PersonList
                query={query}
                noun="invitations"
                skeleton={PersonSkeletonWithActions}
                errorTitle={t("loadError")}
                empty={<PeopleEmpty icon={Icon} title={t(`${direction}None`)} description={t(`${direction}NoneBody`)} />}
                renderRow={(item, index) => (
                    <PersonRow key={item.id} item={item} index={index} viewerId={viewerId}
                        actions={<FriendButton user={item} friendship={direction} invitation />} />
                )}
            />
        </section>
    );
}

function TeamInvitationRow({ item }) {
    const t = useTranslations("contact");
    const tInv = useTranslations("contact.invitations");
    const { showAlert } = useApp();
    const { respond } = useTeamAction();
    const { team, invitedBy } = item;
    const answering = respond.isPending && respond.variables?.accept;

    // mutateAsync: the row leaves once the lists refetch, which can unmount it before the answer returns.
    const answer = (accept) => respond.mutateAsync({ teamId: team.id, accept }).then(
        () => showAlert(200, accept ? tInv("joined", { team: team.name }) : tInv("declinedTeam", { team: team.name })),
        failAlert(showAlert, t("somethingWrong")),
    );

    return (
        <li className="flex items-center gap-3 px-4 py-3">
            <TeamAvatar />
            <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{team.name}</p>
                <p className="truncate text-xs text-muted-foreground">{tInv("invitedBy", { name: invitedBy.username })}</p>
            </div>
            <div className="flex items-center gap-2">
                <Button size="sm" disabled={respond.isPending} onClick={() => answer(true)} aria-label={tInv("acceptTeam", { team: team.name })}>
                    {answering ? <Spinner /> : <LuCheck aria-hidden="true" />}
                    <span className="max-sm:sr-only">{tInv("accept")}</span>
                </Button>
                <Button variant="outline" size="sm" disabled={respond.isPending} onClick={() => answer(false)} aria-label={tInv("declineTeam", { team: team.name })}>
                    {respond.isPending && !answering ? <Spinner /> : <LuX aria-hidden="true" />}
                    <span className="max-sm:sr-only">{tInv("decline")}</span>
                </Button>
            </div>
        </li>
    );
}

function TeamSection({ viewerId }) {
    const t = useTranslations("contact.invitations");
    const { status } = useSession();
    const isAuthed = !!viewerId || status === 'authenticated';
    const query = useInfiniteQuery(teamQueries.invitations(isAuthed ? 'authenticated' : status));

    return (
        <section aria-labelledby="invitations-teams-heading" className="flex flex-col gap-3">
            <h2 id="invitations-teams-heading" className="flex min-h-8 items-center gap-2 text-sm font-medium text-foreground">
                <LuUsers className="size-4 text-muted-foreground" aria-hidden="true" />
                {t("teams")}
            </h2>
            <PersonList
                query={query}
                noun="team invitations"
                errorTitle={t("teamsError")}
                empty={<PeopleEmpty icon={LuUsers} title={t("teamsNone")} description={t("teamsNoneBody")} />}
                renderRow={(item) => <TeamInvitationRow key={item.team.id} item={item} />}
            />
        </section>
    );
}

/** Invitations tab: pending requests I received (Accept / Decline) and sent (Cancel), each its own infinite list. */
export default function InvitationsTab({ viewerId }) {
    return (
        <div className="flex flex-col gap-6">
            <Section direction="received" viewerId={viewerId} />
            <Section direction="sent" viewerId={viewerId} />
            <TeamSection viewerId={viewerId} />
        </div>
    );
}

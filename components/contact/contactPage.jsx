'use client';

import { useState } from "react";
import { useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { useSession } from "next-auth/react";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";

import { userQueries } from "@/queries/user.query";
import { friendQueries } from "@/queries/friend.query";
import SearchBar from "@/components/ui/searchBar";
import FriendButton from "./friendButton";
import FriendsTab from "./friendsTab";
import InvitationsTab from "./invitationsTab";
import { PeopleEmpty, PersonList, PersonRow, PersonSkeletonWithActions } from "./personRow";

import { Button } from "@/components/shadcn/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/shadcn/tabs";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/shadcn/input-group";

import { LuInbox, LuSearch, LuSend, LuUserPlus, LuUsers, LuUserSearch, LuX } from "react-icons/lu";

const TABS = ['find', 'friends', 'invitations'];

function FindPeople({ viewerId }) {
    const t = useTranslations("contact");
    const { status } = useSession();
    const [search, setSearch] = useState('');
    const isAuthed = !!viewerId || status === 'authenticated';
    const query = useInfiniteQuery(userQueries.users(isAuthed ? 'authenticated' : status, search));

    const people = query.data?.pages?.flatMap((page) => page?.items || []) || [];
    const hasQuery = search.trim().length > 0;
    const isInitialLoading = !isAuthed && query.isLoading && people.length === 0;
    const countArgs = { count: people.length, more: query.hasNextPage ? "yes" : "no" };
    const listLabel = isInitialLoading
        ? t("find.loadingPeople")
        : hasQuery ? t("find.countMatching", { ...countArgs, query: search.trim() }) : t("find.count", countArgs);

    return (
        <>
            <section className="w-full" aria-label={t("find.searchLabel")}>
                <SearchBar
                    placeholder={t("find.placeholder")}
                    search={search}
                    setSearch={setSearch}
                    pending={query.isLoading}
                    isFilter={false}
                />
            </section>

            <section aria-labelledby="contacts-list-heading" className="flex flex-col gap-3">
                <h2 id="contacts-list-heading" className="flex min-h-8 items-center gap-2 text-sm font-medium text-foreground">
                    <LuUsers className="size-4 text-muted-foreground" aria-hidden="true" />
                    <span aria-live="polite">{listLabel}</span>
                </h2>

                <PersonList
                    query={query}
                    noun="people"
                    skeleton={PersonSkeletonWithActions}
                    errorTitle={t("find.errorTitle")}
                    empty={hasQuery ? (
                        <PeopleEmpty icon={LuUserSearch} title={t("find.noMatch")} description={t("find.noMatchBody")}>
                            <Button variant="outline" size="sm" onClick={() => setSearch('')}>{t("find.clear")}</Button>
                        </PeopleEmpty>
                    ) : (
                        <PeopleEmpty icon={LuUserSearch} title={t("find.none")} description={t("find.noneBody")} />
                    )}
                    renderRow={(item, index) => (
                        <PersonRow key={item.id} item={item} index={index} viewerId={viewerId}
                            actions={<FriendButton user={item} friendship={item.friendship ?? null} />} />
                    )}
                />
            </section>
        </>
    );
}

export default function Contact({ state, setState, viewerId }) {
    const t = useTranslations("contact.page");
    const { status } = useSession();
    const searchParams = useSearchParams();
    const requested = searchParams?.get('tab');
    const tab = TABS.includes(requested) ? requested : 'find';
    const isAuthed = !!viewerId || status === 'authenticated';
    const { data: counts } = useQuery(friendQueries.counts(isAuthed ? 'authenticated' : status));
    const isVisible = state !== false;

    // The tab lives in the URL (reloads and notification links land on it). The native history call updates
    // useSearchParams without a server round trip, which router.replace would make to re-run the page's prefetch.
    const setTab = (next) => {
        const params = new URLSearchParams(searchParams);
        params.set('tab', next);
        window.history.replaceState(null, '', `${window.location.pathname}?${params.toString()}`);
    };

    const count = (n) => (n > 0 ? <span className="text-muted-foreground tabular">{n}</span> : null);

    return (
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 pt-6 pb-10 sm:px-6 lg:pt-10">
            <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
                <div className="space-y-2">
                    <h1 className="text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
                        {t("title")}
                    </h1>
                    <p className="max-w-[60ch] text-sm text-muted-foreground">
                        {t("intro")}
                    </p>
                </div>
                {typeof setState === 'function' && (
                    <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        className="self-start sm:self-auto"
                        onClick={() => setState(false)}
                        aria-label={t("close")}
                    >
                        <LuX />
                    </Button>
                )}
            </header>

            <Tabs value={tab} onValueChange={setTab}>
                <TabsList>
                    <TabsTrigger value="find"><LuUserSearch aria-hidden="true" />{t("tabFind")}</TabsTrigger>
                    <TabsTrigger value="friends"><LuUsers aria-hidden="true" />{t("tabFriends")}{count(counts?.friends)}</TabsTrigger>
                    <TabsTrigger value="invitations"><LuUserPlus aria-hidden="true" />{t("tabInvitations")}{count((counts?.received ?? 0) + (counts?.teamInvitations ?? 0))}</TabsTrigger>
                </TabsList>
            </Tabs>

            {/* Only the open tab is mounted, so only it fetches. */}
            {isVisible && (
                tab === 'friends' ? (
                    <FriendsTab viewerId={viewerId} />
                ) : tab === 'invitations' ? (
                    <InvitationsTab viewerId={viewerId} />
                ) : (
                    <FindPeople viewerId={viewerId} />
                )
            )}
        </div>
    );
}

/**
 * Skeleton shown while the /contact page suspends during initial fetch.
 * Mirrors the frame, header, tabs and person list rows so there is no layout jump.
 */
export function ContactSkeleton({ tab = 'find' }) {
    const t = useTranslations("contact");
    return (
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 pt-6 pb-10 sm:px-6 lg:pt-10 [&>*]:![animation:none]" role="status" aria-busy="true" aria-label={t("page.loading")}>
            <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
                <div className="space-y-2">
                    <h1 className="text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
                        {t("page.title")}
                    </h1>
                    <p className="max-w-[60ch] text-sm text-muted-foreground">
                        {t("page.intro")}
                    </p>
                </div>
            </header>

            <Tabs defaultValue={tab} value={tab} onValueChange={() => {}}>
                <TabsList>
                    <TabsTrigger value="find"><LuUserSearch aria-hidden="true" />{t("page.tabFind")}</TabsTrigger>
                    <TabsTrigger value="friends"><LuUsers aria-hidden="true" />{t("page.tabFriends")}</TabsTrigger>
                    <TabsTrigger value="invitations"><LuUserPlus aria-hidden="true" />{t("page.tabInvitations")}</TabsTrigger>
                </TabsList>
            </Tabs>

            {tab === 'friends' ? (
                <section aria-label={t("friends.label")} className="flex flex-col gap-3">
                    <div className="flex w-full flex-col gap-2.5">
                        <InputGroup className="h-10 bg-background">
                            <InputGroupAddon aria-hidden="true">
                                <LuSearch />
                            </InputGroupAddon>
                            <InputGroupInput type="search" placeholder={t("friends.searchPlaceholder")} readOnly aria-label={t("friends.searchPlaceholder")} />
                        </InputGroup>
                    </div>
                    <ul className="@container m-0 list-none divide-y overflow-hidden rounded-lg border bg-card p-0" aria-busy="true">
                        {Array.from({ length: 6 }, (_, index) => <PersonSkeletonWithActions key={index} />)}
                    </ul>
                </section>
            ) : tab === 'invitations' ? (
                <div className="flex flex-col gap-6">
                    <section className="flex flex-col gap-3">
                        <h2 className="flex min-h-8 items-center gap-2 text-sm font-medium text-foreground">
                            <LuInbox className="size-4 text-muted-foreground" aria-hidden="true" />
                            {t("page.received")}
                        </h2>
                        <ul className="@container m-0 list-none divide-y overflow-hidden rounded-lg border bg-card p-0" aria-busy="true">
                            {Array.from({ length: 3 }, (_, index) => <PersonSkeletonWithActions key={index} />)}
                        </ul>
                    </section>
                    <section className="flex flex-col gap-3">
                        <h2 className="flex min-h-8 items-center gap-2 text-sm font-medium text-foreground">
                            <LuSend className="size-4 text-muted-foreground" aria-hidden="true" />
                            {t("page.sent")}
                        </h2>
                        <ul className="@container m-0 list-none divide-y overflow-hidden rounded-lg border bg-card p-0" aria-busy="true">
                            {Array.from({ length: 3 }, (_, index) => <PersonSkeletonWithActions key={index} />)}
                        </ul>
                    </section>
                </div>
            ) : (
                <>
                    <section className="w-full" aria-label={t("find.searchLabel")}>
                        <div className="flex w-full flex-col gap-2.5">
                            <InputGroup className="h-10 bg-background">
                                <InputGroupAddon aria-hidden="true">
                                    <LuSearch />
                                </InputGroupAddon>
                                <InputGroupInput
                                    type="search"
                                    placeholder={t("find.placeholder")}
                                    readOnly
                                    aria-label={t("find.placeholder")}
                                />
                            </InputGroup>
                        </div>
                    </section>

                    <section aria-labelledby="contacts-list-heading" className="flex flex-col gap-3">
                        <h2 id="contacts-list-heading" className="flex min-h-8 items-center gap-2 text-sm font-medium text-foreground">
                            <LuUsers className="size-4 text-muted-foreground" aria-hidden="true" />
                            <span aria-live="polite">{t("find.loadingPeople")}</span>
                        </h2>

                        <ul className="@container m-0 list-none divide-y overflow-hidden rounded-lg border bg-card p-0" aria-busy="true">
                            {Array.from({ length: 6 }, (_, index) => (
                                <PersonSkeletonWithActions key={index} />
                            ))}
                        </ul>
                    </section>
                </>
            )}
        </div>
    );
}

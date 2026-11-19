'use client'

import { useState } from "react";
import { useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { useSession } from "next-auth/react";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";

import { chatQueries } from "@/queries/chat.query";

import { ErrorReload } from "@/components/ui/error";
import { CHAT_HEIGHT } from "@/components/chat/chatHeight";
import { ConversationRow, ConversationSkeleton } from "@/components/chat/conversationRow";
import NewTeamDialog from "@/components/chat/newTeamDialog";

import { Button } from "@/components/shadcn/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/shadcn/empty";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/shadcn/input-group";
import { Tabs, TabsList, TabsTrigger } from "@/components/shadcn/tabs";

import { Skeleton } from "@/components/shadcn/skeleton";

import { LuInbox, LuLoaderCircle, LuMessageSquare, LuSearch, LuUsers } from "react-icons/lu";

export function InboxSkeleton() {
    return (
        <div className={`flex min-w-0 flex-col gap-4 max-md:px-4 max-md:pt-4 max-md:pb-2 ${CHAT_HEIGHT} [&>*]:![animation:none]`} aria-hidden="true">
            <Skeleton className="h-8 w-24 rounded-md shrink-0 self-start" />
            <Skeleton className="h-9 w-full rounded-md" />
            <div className="flex h-9 w-44 rounded-lg bg-muted/60 p-1">
                <Skeleton className="h-full w-1/2 rounded-md" />
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto">
                <div className="flex flex-col">
                    <div className="divide-y overflow-hidden rounded-lg border">
                        <ConversationSkeleton rows={5} />
                    </div>
                </div>
            </div>
        </div>
    );
}

const TABS = ['all', 'requests'];

function LoadMore({ hasNextPage, isFetchingNextPage, fetchNextPage, isError }) {
    const t = useTranslations("chat.inbox");
    if (isError) {
        return (
            <div className="flex justify-center py-3 text-sm text-muted-foreground" role="alert">
                <span className="flex items-center gap-2">
                    {t("loadMoreError")}
                    <Button variant="link" size="xs" onClick={() => fetchNextPage()}>{t("tryAgain")}</Button>
                </span>
            </div>
        );
    }
    if (!hasNextPage) return null;
    return (
        <div className="flex justify-center py-3">
            <Button type="button" variant="outline" size="sm" onClick={() => fetchNextPage()} disabled={isFetchingNextPage}>
                {isFetchingNextPage && <LuLoaderCircle className="animate-spin" aria-hidden="true" />}
                {isFetchingNextPage ? t("loading") : t("loadMore")}
            </Button>
        </div>
    );
}

function InboxList({ tab, filter, activeId }) {
    const t = useTranslations("chat.inbox");
    const { status } = useSession();
    const query = useInfiniteQuery({ ...chatQueries.inbox(tab), enabled: status === 'authenticated' });
    const items = query.data?.pages?.flatMap((page) => page?.items || []) ?? [];
    const isLoading = query.isLoading || status === 'loading';
    const needle = filter.trim().toLowerCase();
    const shown = needle ? items.filter((item) => (item.title || '').toLowerCase().includes(needle)) : items;

    if (!isLoading && query.isError && items.length === 0) {
        return <ErrorReload data={query.error} refetch={() => query.refetch()} title={t("loadError")} />;
    }

    const loadMore = (
        <LoadMore
            hasNextPage={query.hasNextPage}
            isFetchingNextPage={query.isFetchingNextPage}
            fetchNextPage={query.fetchNextPage}
            isError={query.isError && items.length > 0}
        />
    );

    if (!isLoading && shown.length === 0) {
        const Icon = tab === 'requests' ? LuInbox : LuMessageSquare;
        const title = needle ? t("noMatch") : tab === 'requests' ? t("noRequests") : t("noConversations");
        const description = needle
            ? t("noMatchBody")
            : tab === 'requests'
                ? t("noRequestsBody")
                : t("noConversationsBody");
        return (
            <div className="flex flex-col">
                <Empty className="border border-dashed">
                    <EmptyHeader>
                        <EmptyMedia variant="icon"><Icon aria-hidden="true" /></EmptyMedia>
                        <EmptyTitle>{title}</EmptyTitle>
                        <EmptyDescription>{description}</EmptyDescription>
                    </EmptyHeader>
                </Empty>
                {needle && loadMore}
            </div>
        );
    }

    return (
        <div className="flex flex-col">
            <div className="divide-y overflow-hidden rounded-lg border" aria-busy={isLoading}>
                {isLoading
                    ? <ConversationSkeleton />
                    : shown.map((item) => <ConversationRow key={item.id} item={item} active={item.id === activeId} />)}
            </div>
            {loadMore}
        </div>
    );
}

export default function Inbox({ activeId }) {
    const t = useTranslations("chat.inbox");
    const { status } = useSession();
    const searchParams = useSearchParams();
    const requested = searchParams?.get('tab');
    const [tab, setTab] = useState(TABS.includes(requested) ? requested : 'all');
    const [filter, setFilter] = useState('');
    const [creating, setCreating] = useState(false);
    const requests = useQuery({ ...chatQueries.unread(), enabled: status === 'authenticated' }).data?.requests ?? 0;

    return (
        // Phones: the layout has no padding (the pane runs edge to edge), so the inbox keeps its own.
        <div className={`flex min-w-0 flex-col gap-4 max-md:px-4 max-md:pt-4 max-md:pb-2 ${CHAT_HEIGHT}`}>
            <Button type="button" variant="outline" size="sm" className="shrink-0 self-start" onClick={() => setCreating(true)}>
                <LuUsers aria-hidden="true" />{t("newTeam")}
            </Button>
            <NewTeamDialog open={creating} onOpenChange={setCreating} />
            <InputGroup>
                <InputGroupAddon aria-hidden="true"><LuSearch /></InputGroupAddon>
                <InputGroupInput
                    type="search"
                    value={filter}
                    onChange={(e) => setFilter(e.target.value)}
                    placeholder={t("filter")}
                    aria-label={t("filter")}
                    autoComplete="off"
                />
            </InputGroup>
            <Tabs value={tab} onValueChange={setTab}>
                <TabsList>
                    <TabsTrigger value="all"><LuMessageSquare aria-hidden="true" />{t("tabAll")}</TabsTrigger>
                    <TabsTrigger value="requests">
                        <LuInbox aria-hidden="true" />{t("tabRequests")}
                        {requests > 0 && <span className="text-muted-foreground tabular">{requests}</span>}
                    </TabsTrigger>
                </TabsList>
            </Tabs>
            <div className="min-h-0 flex-1 overflow-y-auto">
                <InboxList key={tab} tab={tab} filter={filter} activeId={activeId} />
            </div>
        </div>
    );
}

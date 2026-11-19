'use client'

import { useSearchParams } from "next/navigation";
import { useSession } from "next-auth/react";
import { useTranslations } from "next-intl";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";

import { userQueries } from "@/queries/user.query";
import { useDismissNotifications, useMarkNotificationsRead } from "@/mutations/user.mutation";

import { ErrorReload } from "@/components/ui/error";
import { NotificationEmpty, NotificationItem, NotificationSkeleton } from "@/components/ui/notificationCenter";

import { Button } from "@/components/shadcn/button";
import { Skeleton } from "@/components/shadcn/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/shadcn/tabs";

import { LuBell, LuCheck, LuLoaderCircle, LuMailOpen } from "react-icons/lu";

const TABS = ['all', 'unread'];

function LoadMore({ hasNextPage, isFetchingNextPage, fetchNextPage, isError }) {
    const t = useTranslations("notification");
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

function NotificationList({ status, unread }) {
    const t = useTranslations("notification");
    const query = useInfiniteQuery(userQueries.notifications(status, { unread }));
    const markRead = useMarkNotificationsRead();
    const dismiss = useDismissNotifications();
    const items = query.data?.pages?.flatMap((page) => page?.items || []) ?? [];
    const isLoading = query.isLoading || status === 'loading';

    if (!isLoading && query.isError && items.length === 0) {
        return <ErrorReload data={query.error} refetch={() => query.refetch()} title={t("loadErrorPage")} />;
    }

    if (!isLoading && items.length === 0) {
        return <NotificationEmpty unreadOnly={unread} className="border border-dashed" />;
    }

    return (
        <div className="flex flex-col">
            <div className="divide-y overflow-hidden rounded-lg border" aria-busy={isLoading}>
                {isLoading
                    ? <NotificationSkeleton rows={5} />
                    : items.map((item) => (
                        <NotificationItem
                            key={item.id}
                            item={item}
                            onOpen={(it) => { if (!it.read) markRead.mutate({ ids: [it.id] }); }}
                            onDismiss={(it) => dismiss.mutate([it.id])}
                        />
                    ))}
            </div>
            <LoadMore
                hasNextPage={query.hasNextPage}
                isFetchingNextPage={query.isFetchingNextPage}
                fetchNextPage={query.fetchNextPage}
                isError={query.isError && items.length > 0}
            />
        </div>
    );
}

export default function NotificationsPage({ viewerId }) {
    const t = useTranslations("notification");
    const { status } = useSession();
    const isAuthed = !!viewerId || status === 'authenticated';
    const authStatus = isAuthed ? 'authenticated' : status;
    const searchParams = useSearchParams();
    const requested = searchParams?.get('tab');
    const defaultTab = TABS.includes(requested) ? requested : 'all';
    const markRead = useMarkNotificationsRead();
    const first = useInfiniteQuery(userQueries.notifications(authStatus)).data?.pages?.[0];
    const countQuery = useQuery(userQueries.notificationCount(authStatus));
    const count = countQuery.data;
    const unreadCount = count ?? 0;
    // The line under the title states what the data says, not what the page is for.
    // null = still loading (skeleton); undefined = the count failed and the list cannot say, so no line.
    const hasItems = Boolean(first?.items?.length);
    const finding = !first ? null
        : count !== undefined ? (unreadCount > 0 ? t("unreadCount", { count: unreadCount }) : hasItems ? t("caughtUp") : t("empty"))
        : !countQuery.isError ? null
        : hasItems ? undefined : t("empty");

    return (
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 pt-6 pb-10 sm:px-6 lg:pt-10">
            <header className="flex flex-wrap items-start justify-between gap-4">
                <div className="space-y-2">
                    <h1 className="text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
                        {t("title")}
                    </h1>
                    {finding ? (
                        <p className="text-sm text-muted-foreground tabular" aria-live="polite">{finding}</p>
                    ) : finding === null && (
                        <Skeleton className="h-4 w-28" />
                    )}
                </div>
                <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => { if (unreadCount > 0) markRead.mutate({ all: true }); }}
                    aria-disabled={unreadCount === 0}
                    disabled={markRead.isPending}
                    className={unreadCount === 0 ? "cursor-default text-muted-foreground hover:bg-transparent hover:text-muted-foreground" : undefined}
                >
                    <LuCheck aria-hidden="true" />
                    {t("markAll")}
                </Button>
            </header>

            <Tabs defaultValue={defaultTab} className="gap-4">
                <TabsList>
                    <TabsTrigger value="all"><LuBell aria-hidden="true" />{t("all")}</TabsTrigger>
                    <TabsTrigger value="unread">
                        <LuMailOpen aria-hidden="true" />{t("unread")}
                        {unreadCount > 0 && <span className="text-muted-foreground tabular">{unreadCount}</span>}
                    </TabsTrigger>
                </TabsList>
                <TabsContent value="all">
                    <NotificationList status={authStatus} unread={false} />
                </TabsContent>
                <TabsContent value="unread">
                    <NotificationList status={authStatus} unread />
                </TabsContent>
            </Tabs>
        </div>
    );
}

export function NotificationsPageSkeleton() {
    const t = useTranslations("notification");
    return (
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 pt-6 pb-10 sm:px-6 lg:pt-10 [&>*]:![animation:none]" role="status" aria-busy="true" aria-label={t("loadingPage")}>
            <header className="flex flex-wrap items-start justify-between gap-4">
                <div className="space-y-2">
                    <h1 className="text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
                        {t("title")}
                    </h1>
                    <Skeleton className="h-4 w-28" />
                </div>
                <div className="h-8 w-28 rounded-md border" />
            </header>

            <div className="flex flex-col gap-4">
                <div className="inline-flex h-9 w-fit items-center justify-center rounded-lg bg-muted p-[3px] text-muted-foreground">
                    <div className="inline-flex items-center justify-center gap-1.5 rounded-md bg-background px-3 py-1 text-sm font-medium text-foreground shadow-xs">
                        <LuBell className="size-4" aria-hidden="true" />
                        {t("all")}
                    </div>
                    <div className="inline-flex items-center justify-center gap-1.5 rounded-md px-3 py-1 text-sm font-medium text-muted-foreground">
                        <LuMailOpen className="size-4" aria-hidden="true" />
                        {t("unread")}
                    </div>
                </div>

                <div className="divide-y overflow-hidden rounded-lg border">
                    <NotificationSkeleton rows={5} />
                </div>
            </div>
        </div>
    );
}

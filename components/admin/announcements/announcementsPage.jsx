'use client';

import { useTranslations } from "next-intl";
import { useState } from "react";
import Link from "next/link";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";

import { adminClient } from "@/clients/premium.client";
import { adminKeys } from "@/keys/admin.keys";
import { useApp } from "@/contexts/appContext";
import { QUERY_TIMES, retryTransient } from "@/lib/queryTimes";
import { adminQueries } from "@/queries/premium.query";
import { useAdminUpdateAnnouncement } from "@/mutations/premium.mutation";
import { ConfirmDialog } from "@/components/admin/confirmDialog";
import PageHeader from "@/components/admin/shell/pageHeader";
import Panel from "@/components/admin/ui/panel";
import RelTime from "@/components/admin/ui/relTime";
import RowAction from "@/components/admin/ui/rowAction";
import { formatDateTime, formatNumber, formatRelative } from "@/components/admin/ui/format";
import { Badge } from "@/components/shadcn/badge";
import { Button } from "@/components/shadcn/button";
import { Skeleton } from "@/components/shadcn/skeleton";

import { LuBan, LuPlus, LuRefreshCw, LuUndo2 } from "react-icons/lu";

const STATUS = {
    queued: { label: "Queued", variant: "info" },
    scheduled: { label: "Scheduled", variant: "info" },
    sending: { label: "Sending", variant: "primary" },
    sent: { label: "Sent", variant: "success" },
    cancelled: { label: "Cancelled", variant: "muted" },
    retracted: { label: "Retracted", variant: "warning" },
};

/** "Everyone", "Roles: student", "Learners of rust-basics", "3 users". */
export function describeAudience(audience, courses) {
    switch (audience?.type) {
        case "all": return "Everyone";
        case "role": return `Roles: ${audience.roles.join(", ")}`;
        case "course": return `Learners of ${courses?.find((course) => course.id === audience.courseId)?.title || audience.courseId}`;
        case "users": return audience.userIds.length === 1 ? "1 user" : `${formatNumber(audience.userIds.length)} users`;
        default: return "—";
    }
}

function reach(item) {
    if (item.status === "scheduled") return `Sends ${formatDateTime(item.sendAt)}`;
    if (item.recipients == null) return null;
    const rate = item.recipients > 0 ? Math.round(((item.readCount || 0) / item.recipients) * 100) : 0;
    return `${formatNumber(item.recipients)} recipients · read by ${formatNumber(item.readCount || 0)} (${rate}%)`;
}

/** Notifications the team sent (announcement.send, docs/notification-plan.md 3): reach, read rate, cancel or retract. */
export default function AnnouncementsPage() {
    const tDelivery = useTranslations("common.announcementDelivery");
    const { showAlert } = useApp();
    const update = useAdminUpdateAnnouncement();
    const [dialog, setDialog] = useState(null);
    const courses = useQuery(adminQueries.courses()).data?.courses;
    const query = useInfiniteQuery({
        queryKey: adminKeys.announcements(),
        queryFn: ({ pageParam }) => adminClient.listAnnouncements({ cursor: pageParam || undefined }),
        initialPageParam: null,
        getNextPageParam: (page) => page.nextCursor,
        ...QUERY_TIMES.live,
        retry: retryTransient,
        refetchInterval: (query) => query.state.data?.pages.some(page =>
            page.items.some(item => ["queued", "scheduled", "sending"].includes(item.status))) ? 15000 : false,
        refetchIntervalInBackground: false,
    });

    const items = (query.data?.pages || []).flatMap((page) => page.items);
    const scheduled = items.filter((item) => item.status === "scheduled").length;
    const lastSent = items.find((item) => item.status === "sent");
    const finding = scheduled
        ? `${formatNumber(scheduled)} scheduled`
        : lastSent ? `Last sent ${formatRelative(lastSent.sentAt)}` : "Nothing sent yet";

    const run = (item, input, done) => update.mutate(
        { id: item.id, ...input },
        {
            onSuccess: (row) => row?.dispatchError ? showAlert(503, tDelivery("unconfirmed"), undefined, { severity: "warning", description: tDelivery("checkBeforeRetry") }) : showAlert(200, done),
            onError: (error) => showAlert(error?.status || 500, error?.message || "The announcement was not changed"),
        }
    );

    return (
        <>
            <PageHeader
                title="Announcements"
                description={query.isPending ? null : finding}
                actions={(
                    <Button asChild>
                        <Link href="/admin/announcements/new"><LuPlus aria-hidden="true" />New announcement</Link>
                    </Button>
                )}
            />

            <Panel bare label="Announcements" busy={query.isPending} className="overflow-hidden" footer={query.hasNextPage && (
                <div className="flex justify-center">
                    <Button variant="outline" size="sm" onClick={() => query.fetchNextPage()} disabled={query.isFetchingNextPage}>
                        {query.isFetchingNextPage ? "Loading…" : "Load more"}
                    </Button>
                </div>
            )}>
                {query.isPending ? (
                    <ul className="divide-y divide-border">
                        {Array.from({ length: 4 }, (_, index) => <li key={index} className="px-4 py-3"><Skeleton className="h-12 w-full" /></li>)}
                    </ul>
                ) : query.isError ? (
                    <p className="p-4 text-sm">Couldn&apos;t load the announcements. <button type="button" className="font-medium text-primary-ink hover:underline" onClick={() => query.refetch()}>Retry</button></p>
                ) : items.length === 0 ? (
                    <p className="p-4 text-sm text-muted-foreground">No announcement has been sent yet.</p>
                ) : (
                    <ul className="divide-y divide-border">
                        {items.map((item) => {
                            const status = STATUS[item.status] || { label: item.status, variant: "muted" };
                            return (
                                <li key={item.id} className="flex items-start gap-3 px-4 py-3">
                                    <div className="min-w-0 flex-1 space-y-1">
                                        <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
                                            <Badge variant={status.variant}>{status.label}</Badge>
                                            <span className="font-medium text-foreground">{describeAudience(item.audience, courses)}</span>
                                            <span><RelTime value={item.createdAt} />{item.createdBy ? ` by ${item.createdBy}` : ""}</span>
                                        </p>
                                        <p className="text-sm font-medium break-words">{item.title}</p>
                                        <p className="line-clamp-2 text-sm break-words whitespace-pre-line text-muted-foreground">{item.body}</p>
                                        {item.dispatchError && <p className="text-xs text-destructive">Queue receipt unconfirmed.</p>}
                                        {item.canRetry && <p className="text-xs text-muted-foreground">Delivery needs attention.</p>}
                                        {item.lastAttemptAt && <p className="text-xs text-muted-foreground">
                                            Attempt {item.attempts} at {formatDateTime(item.lastAttemptAt)}
                                        </p>}
                                        {reach(item) && <p className="text-xs text-muted-foreground tabular-nums">{reach(item)}</p>}
                                    </div>
                                    {item.canRetry && query.data?.pages[0]?.queue && (
                                        <RowAction icon={LuRefreshCw} label="Retry delivery" target={item.title} disabled={update.isPending}
                                            onClick={() => setDialog({ kind: "retry", item })} />
                                    )}
                                    {["queued", "scheduled"].includes(item.status) && (
                                        <RowAction icon={LuBan} label="Cancel" target={item.title} tone="warning" disabled={update.isPending} onClick={() => setDialog({ kind: "cancel", item })} />
                                    )}
                                    {item.status === "sent" && (
                                        <RowAction icon={LuUndo2} label="Retract" target={item.title} tone="danger" disabled={update.isPending} onClick={() => setDialog({ kind: "retract", item })} />
                                    )}
                                </li>
                            );
                        })}
                    </ul>
                )}
            </Panel>

            <ConfirmDialog
                open={dialog?.kind === "retry"}
                onOpenChange={(open) => !open && setDialog(null)}
                title="Retry delivery?"
                description={`Queue "${dialog?.item?.title}" again for the original audience.`}
                confirmLabel="Retry delivery"
                onConfirm={() => run(dialog.item, { action: "retry" }, "Retry submitted")}
            />
            <ConfirmDialog
                open={dialog?.kind === "cancel"}
                onOpenChange={(open) => !open && setDialog(null)}
                title="Cancel this announcement?"
                description={`"${dialog?.item?.title}" will not be sent. Nobody has received it yet.`}
                confirmLabel="Cancel announcement"
                reasonLabel="Reason"
                onConfirm={(reason) => run(dialog.item, { action: "cancel", reason }, "Announcement cancelled")}
            />
            <ConfirmDialog
                open={dialog?.kind === "retract"}
                onOpenChange={(open) => !open && setDialog(null)}
                title="Retract this announcement?"
                description={`"${dialog?.item?.title}" leaves the inbox of ${formatNumber(dialog?.item?.recipients || 0)} learners. To correct it, send a new one.`}
                confirmLabel="Retract"
                reasonLabel="Reason"
                onConfirm={(reason) => run(dialog.item, { action: "retract", reason }, "Announcement retracted")}
            />
        </>
    );
}

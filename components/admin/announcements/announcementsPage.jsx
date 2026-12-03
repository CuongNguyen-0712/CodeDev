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
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/shadcn/table";
import { TableSkeleton } from "@/components/admin/ui/adminSkeleton";
import LoadMore from "@/components/admin/ui/loadMore";
import ListErrorLine from "@/components/admin/ui/listErrorLine";
import { EmptyLine } from "@/components/admin/ui/listSkeleton";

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

            <Panel bare label="Announcements" busy={query.isPending} className="overflow-hidden" footer={items.length > 0 && <LoadMore className="" shown={items.length} hasMore={query.hasNextPage} loading={query.isFetchingNextPage} onMore={() => query.fetchNextPage()} />}>
                {query.isPending ? (
                    <TableSkeleton bare rows={5} columns={5} label="Loading announcements" />
                ) : query.isError ? (
                    <ListErrorLine noun="announcements" onRetry={() => query.refetch()} />
                ) : items.length === 0 ? (
                    <EmptyLine>No announcement has been sent yet.</EmptyLine>
                ) : (
                    <Table variant="admin">
                        <TableHeader>
                            <TableRow>
                                <TableHead scope="col" className="px-4">Announcement</TableHead>
                                <TableHead scope="col" className="px-4">Status</TableHead>
                                <TableHead scope="col" className="px-4 @max-2xl:hidden">Audience</TableHead>
                                <TableHead scope="col" className="px-4 @max-3xl:hidden">Reach</TableHead>
                                <TableHead scope="col" className="px-4 text-right @max-xl:hidden">Created</TableHead>
                                <TableHead scope="col" className="px-2"><span className="sr-only">Actions</span></TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {items.map((item) => {
                                const status = STATUS[item.status] || { label: item.status, variant: "muted" };
                                return (
                                    <TableRow key={item.id}>
                                        <TableCell className="w-full max-w-0 px-4">
                                            <span className="block truncate font-medium" title={item.title}>{item.title}</span>
                                            <span className="block truncate text-xs text-muted-foreground" title={item.body}>{item.body}</span>
                                            <span className="block truncate text-xs text-muted-foreground @2xl:hidden">{describeAudience(item.audience, courses)}{reach(item) ? ` · ${reach(item)}` : ""}</span>
                                            {item.dispatchError && <span className="block truncate text-xs text-destructive">Queue receipt unconfirmed.</span>}
                                            {item.canRetry && <span className="block truncate text-xs text-muted-foreground">Delivery needs attention.</span>}
                                            {item.lastAttemptAt && <span className="block truncate text-xs text-muted-foreground">Attempt {item.attempts} at {formatDateTime(item.lastAttemptAt)}</span>}
                                        </TableCell>
                                        <TableCell className="px-4"><Badge variant={status.variant}>{status.label}</Badge></TableCell>
                                        <TableCell className="max-w-56 px-4 @max-2xl:hidden"><span className="block truncate">{describeAudience(item.audience, courses)}</span></TableCell>
                                        <TableCell className="px-4 tabular-nums text-muted-foreground @max-3xl:hidden">{reach(item) || "-"}</TableCell>
                                        <TableCell className="px-4 text-right text-muted-foreground @max-xl:hidden"><RelTime value={item.createdAt} />{item.createdBy && <span className="block text-xs">by {item.createdBy}</span>}</TableCell>
                                        <TableCell className="px-2 text-right">
                                            <span className="flex justify-end">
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
                                            </span>
                                        </TableCell>
                                    </TableRow>
                                );
                            })}
                        </TableBody>
                    </Table>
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

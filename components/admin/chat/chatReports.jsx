'use client';

import { useState } from "react";
import { useInfiniteQuery } from "@tanstack/react-query";

import { adminClient } from "@/clients/premium.client";
import { adminKeys } from "@/keys/admin.keys";
import { useApp } from "@/contexts/appContext";
import { QUERY_TIMES, retryTransient } from "@/lib/queryTimes";
import { ConfirmDialog } from "@/components/admin/confirmDialog";
import PageHeader from "@/components/admin/shell/pageHeader";
import Panel from "@/components/admin/ui/panel";
import Hint from "@/components/admin/ui/hint";
import RelTime from "@/components/admin/ui/relTime";
import RowAction from "@/components/admin/ui/rowAction";
import TabBar from "@/components/admin/ui/tabBar";
import { useUrlFilters } from "@/components/admin/ui/useUrlFilters";
import FileIcon from "@/components/chat/fileIcon";
import { formatDateTime, formatRelative } from "@/components/admin/ui/format";
import BatchBar, { RowCheckbox, SelectAll, useSelection } from "@/components/admin/ui/batchBar";
import { useAdminBulkChatReports, useAdminChatReportAction } from "@/mutations/premium.mutation";
import { Badge } from "@/components/shadcn/badge";
import { Button } from "@/components/shadcn/button";
import { Skeleton } from "@/components/shadcn/skeleton";

import { LuCheck, LuEyeOff } from "react-icons/lu";

const BATCH = [
    { key: "hide", label: "Hide", title: "Hide", reason: true, destructive: true, description: "The messages are unsent for everyone in their conversations and their open reports are closed." },
    { key: "dismiss", label: "Dismiss", title: "Dismiss the reports on", reason: true, description: "The messages stay and their open reports are closed." },
];
const TABS = [{ key: "open", label: "Open" }, { key: "handled", label: "Handled" }];
const DONE = { hide: "Message hidden", dismiss: "Reports dismissed" };

/** Reported chat messages (chat.moderate): only the reported message is shown, never the rest of its conversation. */
export default function ChatReports() {
    const { showAlert } = useApp();
    const act = useAdminChatReportAction();
    const [target, setTarget] = useState(null);
    const bulk = useAdminBulkChatReports();
    const [{ state }, update] = useUrlFilters({ state: TABS.map((tab) => tab.key) }, { state: "open" });
    const handled = state === "handled";
    const query = useInfiniteQuery({
        queryKey: adminKeys.chatReports({ state }),
        queryFn: ({ pageParam }) => adminClient.listChatReports({ state, cursor: pageParam || undefined }),
        initialPageParam: null,
        getNextPageParam: (page) => page.nextCursor || undefined,
        ...QUERY_TIMES.live,
        retry: retryTransient,
    });
    const messages = (query.data?.pages || []).flatMap((page) => page.items);

    const selection = useSelection(`reports|${state}`, messages.map((message) => message.messageId));
    const run = ({ message, action }, reason) => act.mutate(
        { messageId: message.messageId, action, reason },
        {
            onSuccess: (result) => showAlert(200, result?.changed === false ? "Already done" : DONE[action]),
            onError: (error) => showAlert(error?.status || 500, error?.message || "The message was not changed"),
        }
    );
    const label = target ? `the message from ${target.message.sender.username}` : "";

    return (
        <>
            <PageHeader title="Chat reports" description="Review messages members reported, then hide them or dismiss the reports." />
            <TabBar tabs={TABS} value={state} onChange={(key) => update({ state: key })} label="Chat report queues" />
            <Panel bare label="Reports" busy={query.isPending} className="overflow-hidden" footer={query.hasNextPage && (
                <div className="flex justify-center">
                    <Button variant="outline" size="sm" onClick={() => query.fetchNextPage()} disabled={query.isFetchingNextPage}>
                        {query.isFetchingNextPage ? "Loading…" : "Load more"}
                    </Button>
                </div>
            )}>
                {query.isPending ? (
                    <ul className="divide-y divide-border">
                        {Array.from({ length: 4 }, (_, index) => <li key={index} className="px-4 py-3"><Skeleton className="h-14 w-full" /></li>)}
                    </ul>
                ) : query.isError ? (
                    <p className="p-4 text-sm">Couldn&apos;t load the reports. <button type="button" className="font-medium text-primary-ink hover:underline" onClick={() => query.refetch()}>Retry</button></p>
                ) : messages.length === 0 ? (
                    <p className="p-4 text-sm text-muted-foreground">{handled ? "No handled reports yet." : "No reported messages."}</p>
                ) : (
                    <>
                    {!handled && <SelectAll selection={selection} ids={messages.map((message) => message.messageId)} />}
                    <ul className="divide-y divide-border">
                        {messages.map((message) => (
                            <li key={message.messageId} className="flex flex-wrap items-start gap-3 px-4 py-3">
                                {!handled && <RowCheckbox selection={selection} id={message.messageId} title={`the message from ${message.sender.username}`} />}
                                <div className="min-w-0 flex-1 space-y-1">
                                    <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
                                        <span className="font-medium text-foreground">{message.sender.nickname || message.sender.username}</span>
                                        <RelTime value={message.firstReportedAt} />
                                        {handled && <Hint content={formatDateTime(message.resolvedAt)}><span>Handled {formatRelative(message.resolvedAt)} by {message.resolvedBy || "a removed admin"}</span></Hint>}
                                        <Badge variant="muted">{message.conversationKind === "team" ? "Team chat" : "Direct chat"}</Badge>
                                        <Badge variant="warning">{message.reports} {message.reports === 1 ? "report" : "reports"}</Badge>
                                    </p>
                                    {message.body ? <p className="text-sm break-words whitespace-pre-line">{message.body}</p>
                                        : handled && <p className="text-sm text-muted-foreground italic">Message removed.</p>}
                                    {!handled && message.attachments.length > 0 && (
                                        <ul className="flex flex-wrap gap-2">
                                            {message.attachments.map((attachment, index) => {
                                                const src = `/api/admin/chat-reports/${message.messageId}/attachments/${attachment.id}`;
                                                if (attachment.kind === "file") {
                                                    return (
                                                        <li key={attachment.id} className="w-full">
                                                            <Hint content={attachment.name}>
                                                                <a href={src} className="inline-flex max-w-full items-center gap-2 rounded-md border border-border bg-muted px-3 py-2 text-sm hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
                                                                    <FileIcon name={attachment.name} className="size-4 shrink-0 text-muted-foreground" />
                                                                    <span className="truncate">{attachment.name}</span>
                                                                </a>
                                                            </Hint>
                                                        </li>
                                                    );
                                                }
                                                return (
                                                    <li key={attachment.id}>
                                                        <a href={src} target="_blank" rel="noopener noreferrer" className="block rounded-md focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
                                                            {/* eslint-disable-next-line @next/next/no-img-element -- the route 302s to a short-lived signed URL */}
                                                            <img
                                                                src={src}
                                                                alt={`Image ${index + 1} of ${message.attachments.length} from ${message.sender.username}`}
                                                                loading="lazy"
                                                                className="size-20 rounded-md border border-border bg-muted object-cover"
                                                            />
                                                        </a>
                                                    </li>
                                                );
                                            })}
                                        </ul>
                                    )}
                                    <ul className="list-disc space-y-0.5 pl-4 text-sm break-words text-muted-foreground">
                                        {message.reasons.map((reason, index) => <li key={index}>{reason}</li>)}
                                    </ul>
                                </div>
                                {!handled && <div className="flex flex-wrap items-center gap-1">
                                    <RowAction icon={LuEyeOff} label="Hide" target={`the message from ${message.sender.username}`} tone="danger" disabled={act.isPending} onClick={() => setTarget({ message, action: "hide" })} />
                                    <RowAction icon={LuCheck} label="Dismiss" target={`the reports on the message from ${message.sender.username}`} tone="primary" disabled={act.isPending} onClick={() => setTarget({ message, action: "dismiss" })} />
                                </div>}
                            </li>
                        ))}
                    </ul>
                    </>
                )}
            </Panel>
            <BatchBar selection={selection} actions={handled ? [] : BATCH} run={(action, ids, reason) => bulk.mutateAsync({ ids, action, reason })} />

            <ConfirmDialog
                open={Boolean(target)}
                onOpenChange={(value) => !value && setTarget(null)}
                title={target ? `${target.action === "hide" ? "Hide" : "Dismiss the reports on"} ${label}` : ""}
                description={target?.action === "hide"
                    ? "The message is unsent for everyone in the conversation and its open reports are closed."
                    : "The message stays and the open reports are closed."}
                confirmLabel={target?.action === "hide" ? "Hide message" : "Dismiss reports"}
                destructive={target?.action === "hide"}
                reasonLabel="Reason"
                onConfirm={(reason) => run(target, reason)}
            />
        </>
    );
}

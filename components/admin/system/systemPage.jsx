'use client';

import { useState } from "react";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { adminClient } from "@/clients/premium.client";
import { adminKeys } from "@/keys/admin.keys";
import { useApp } from "@/contexts/appContext";
import { QUERY_TIMES, retryTransient } from "@/lib/queryTimes";
import { useAdmin } from "@/components/admin/adminContext";
import { ConfirmDialog } from "@/components/admin/confirmDialog";
import { QueueStrip } from "@/components/admin/runs/runList";
import PageHeader from "@/components/admin/shell/pageHeader";
import Finding, { plural } from "@/components/admin/ui/finding";
import StatusDot from "@/components/admin/ui/statusDot";
import { formatDateTime, formatNumber, formatRelative, formatTime } from "@/components/admin/ui/format";
import { Badge } from "@/components/shadcn/badge";
import { Button } from "@/components/shadcn/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/shadcn/select";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/shadcn/sheet";
import { Skeleton } from "@/components/shadcn/skeleton";
import { useUrlFilters } from "@/components/admin/ui/useUrlFilters";
import ListErrorLine from "@/components/admin/ui/listErrorLine";
import ListSkeleton, { EmptyLine } from "@/components/admin/ui/listSkeleton";
import RowAction from "@/components/admin/ui/rowAction";
import { cn } from "@/lib/utils";

import { LuCheck, LuExternalLink, LuRefreshCw, LuRotateCw } from "react-icons/lu";

const bytes = (value) => {
    if (!value) return "0 B";
    const units = ["B", "KB", "MB", "GB"];
    const index = Math.min(units.length - 1, Math.floor(Math.log(value) / Math.log(1024)));
    return `${(value / 1024 ** index).toFixed(index ? 1 : 0)} ${units[index]}`;
};

function Panel({ title, badge, action, bare, busy, children }) {
    return (
        <section className="rounded-lg border border-border bg-card" aria-label={title} aria-busy={busy}>
            <header className="flex items-center justify-between gap-3 border-b border-border px-5 py-3">
                <div className="flex min-w-0 items-center gap-2"><h2 className="text-sm font-semibold">{title}</h2>{badge}</div>
                {action}
            </header>
            {bare ? children : <div className="p-5">{children}</div>}
        </section>
    );
}

function GrafanaLink({ url, path, label = "Open in Grafana" }) {
    if (!url) return null;
    return (
        <a href={`${url.replace(/\/$/, "")}${path}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-sm text-primary-ink hover:underline">
            {label}<LuExternalLink aria-hidden="true" className="size-3.5" /><span className="sr-only">(opens in a new tab)</span>
        </a>
    );
}

function Services({ health }) {
    const items = [
        { label: "Database", status: health.database?.status, detail: health.database?.status === "healthy" ? "Answering" : "Not answering" },
        { label: "Cache", status: health.cache?.reachable ? "healthy" : "degraded", detail: `${health.cache?.backend || "—"}${health.cache?.degradedSince ? ` · degraded ${formatRelative(health.cache.degradedSince)}` : ""}` },
        { label: "Storage", status: health.storage?.status, detail: health.storage?.provider || "—" },
        { label: "Jobs", status: health.jobs?.status, detail: health.jobs?.inngest === false ? "Inline (Inngest off)" : `${formatNumber(health.jobs?.deadLettersLastHour ?? 0)} dead letters in the last hour` },
    ];
    return (
        <dl className="mb-6 grid grid-cols-2 overflow-hidden rounded-lg border border-border bg-card @3xl:grid-cols-4">
            {items.map((item, index) => (
                <div key={item.label} className={cn("space-y-1 p-4", index % 2 === 1 && "border-l border-border", index > 1 && "border-t border-border @3xl:border-t-0", index === 2 && "@3xl:border-l")}>
                    <dt className="text-xs text-muted-foreground">{item.label}</dt>
                    <dd><StatusDot status={item.status || "unknown"} /></dd>
                    <dd className="truncate text-xs text-muted-foreground">{item.detail}</dd>
                </div>
            ))}
        </dl>
    );
}

function DeadLetterSheet({ id, onClose }) {
    const query = useQuery({
        queryKey: adminKeys.deadLetter(id),
        queryFn: () => adminClient.getDeadLetter(id),
        enabled: Boolean(id),
        ...QUERY_TIMES.live,
        retry: retryTransient,
    });
    const letter = query.data;
    return (
        <Sheet open={Boolean(id)} onOpenChange={(open) => !open && onClose()}>
            <SheetContent className="w-full overflow-y-auto sm:max-w-xl">
                <SheetHeader>
                    <SheetTitle className="font-mono text-base break-all">{letter?.kind || "Dead letter"}</SheetTitle>
                    <SheetDescription>{letter ? `${letter.source} · ${plural(letter.attempts ?? 0, "attempt")} · ${formatRelative(letter.created_at)}` : "Loading"}</SheetDescription>
                </SheetHeader>
                <div className="space-y-5 px-4 pb-6">
                    {query.isPending ? <Skeleton className="h-32 w-full" /> : query.isError || !letter ? (
                        <p className="text-sm">Couldn&apos;t load this dead letter.</p>
                    ) : (
                        <>
                            <dl className="grid grid-cols-[7rem_minmax(0,1fr)] gap-y-2 text-sm">
                                <dt className="text-muted-foreground">Reference</dt><dd className="font-mono text-xs break-all">{letter.ref}</dd>
                                <dt className="text-muted-foreground">State</dt><dd>{letter.resolved_at ? `Resolved ${formatRelative(letter.resolved_at)}: ${letter.resolution || "—"}` : "Open"}</dd>
                            </dl>
                            <div><h3 className="mb-1 text-xs text-muted-foreground">Error</h3><pre className="max-h-64 overflow-auto rounded-md bg-muted p-3 text-xs whitespace-pre-wrap break-words">{letter.error || "—"}</pre></div>
                            <div><h3 className="mb-1 text-xs text-muted-foreground">Payload</h3><pre className="max-h-96 overflow-auto rounded-md bg-muted p-3 text-xs">{JSON.stringify(letter.payload, null, 2)}</pre></div>
                        </>
                    )}
                </div>
            </SheetContent>
        </Sheet>
    );
}

function DeadLetters({ openCount, grafanaUrl, canResolve, onAct }) {
    const [{ state, source }, update] = useUrlFilters({ state: ["open", "resolved"], source: ["inngest", "outbox"] }, { state: "open" });
    const [openId, setOpenId] = useState(null);
    const filters = { state, source };
    const query = useInfiniteQuery({
        queryKey: adminKeys.deadLetters(filters),
        queryFn: ({ pageParam }) => adminClient.listDeadLetters({ ...filters, cursor: pageParam }),
        initialPageParam: null,
        getNextPageParam: (page) => page.nextCursor,
        ...QUERY_TIMES.live,
        retry: retryTransient,
    });
    const letters = (query.data?.pages || []).flatMap((page) => page.items);

    return (
        <Panel bare busy={query.isPending} title="Dead letters" badge={openCount > 0 && <Badge variant="destructive">{formatNumber(openCount)} open</Badge>} action={<GrafanaLink url={grafanaUrl} path="/d/codedev-jobs" />}>
            <div className="flex flex-wrap gap-2 px-5 py-3">
                <Select value={state} onValueChange={(value) => update({ state: value })}>
                    <SelectTrigger className="w-32" aria-label="Filter by state"><SelectValue /></SelectTrigger>
                    <SelectContent><SelectItem value="open">Open</SelectItem><SelectItem value="resolved">Resolved</SelectItem></SelectContent>
                </Select>
                <Select value={source || "any"} onValueChange={(value) => update({ source: value === "any" ? "" : value })}>
                    <SelectTrigger className="w-36" aria-label="Filter by source"><SelectValue /></SelectTrigger>
                    <SelectContent><SelectItem value="any">Any source</SelectItem><SelectItem value="inngest">Inngest</SelectItem><SelectItem value="outbox">Outbox</SelectItem></SelectContent>
                </Select>
            </div>
            <div className="border-t border-border">
                {query.isPending ? (
                    <ul className="divide-y divide-border"><ListSkeleton /></ul>
                ) : query.isError ? (
                    <ListErrorLine noun="dead letters" onRetry={() => query.refetch()} />
                ) : letters.length === 0 ? (
                    <EmptyLine>{state === "open" && !source ? "No open dead letter. Background work that fails for good lands here." : "No dead letter matches these filters."}</EmptyLine>
                ) : (
                    <ul className="divide-y divide-border">
                        {letters.map((letter) => {
                            const stateLabel = <StatusDot status={letter.resolved_at ? "resolved" : "open"} />;
                            const open = !letter.resolved_at;
                            return (
                                <li key={letter.id} className="flex items-center gap-2 pr-2 hover:bg-muted/60 focus-within:bg-muted/60">
                                    <button
                                        type="button"
                                        aria-label={`Open dead letter ${letter.kind}`}
                                        onClick={() => setOpenId(letter.id)}
                                        className="grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 px-4 py-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring @xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_auto]"
                                    >
                                        <span className="min-w-0">
                                            <span className="block truncate font-medium">{letter.kind}</span>
                                            <span className="block truncate text-sm text-muted-foreground">{letter.source}{letter.ref && <> · <span className="font-mono text-xs">{letter.ref}</span></>}</span>
                                        </span>
                                        <span className="hidden @xl:block">{stateLabel}</span>
                                        <span className="text-right text-sm text-muted-foreground">
                                            <span className="block @xl:hidden">{stateLabel}</span>
                                            <span className="block tabular-nums">{plural(letter.attempts ?? 0, "attempt")}</span>
                                            <span className="block text-xs" title={formatDateTime(letter.created_at)}>{formatRelative(letter.created_at)}</span>
                                        </span>
                                    </button>
                                    {canResolve && open && !String(letter.kind).includes("code-run") && <RowAction icon={LuRotateCw} label="Retry" target={letter.kind} tone="primary" onClick={() => onAct({ kind: "retry", letter })} />}
                                    {canResolve && open && <RowAction icon={LuCheck} label="Resolve" target={letter.kind} onClick={() => onAct({ kind: "resolve", letter })} />}
                                </li>
                            );
                        })}
                    </ul>
                )}
            </div>
            {query.hasNextPage && (
                <div className="flex justify-center border-t border-border p-4">
                    <Button variant="outline" size="sm" onClick={() => query.fetchNextPage()} disabled={query.isFetchingNextPage}>{query.isFetchingNextPage ? "Loading…" : "Load more"}</Button>
                </div>
            )}
            <DeadLetterSheet id={openId} onClose={() => setOpenId(null)} />
        </Panel>
    );
}

function Jobs({ jobs, inngestUrl }) {
    return (
        <Panel title="Jobs" action={inngestUrl && <GrafanaLink url={inngestUrl} path="" label="Open in Inngest" />}>
            <ul className="divide-y divide-border text-sm">
                {jobs.map((job) => (
                    <li key={job.id} className="flex items-baseline justify-between gap-3 py-1.5 first:pt-0 last:pb-0">
                        <span className="min-w-0 truncate font-mono text-xs">{job.id}</span>
                        <span className="shrink-0 text-xs text-muted-foreground"><Badge variant="outline" className="mr-2">{job.kind}</Badge><span className="font-mono">{job.trigger}</span></span>
                    </li>
                ))}
            </ul>
        </Panel>
    );
}

export default function SystemPage() {
    const { can } = useAdmin();
    const { showAlert } = useApp();
    const queryClient = useQueryClient();
    const [acting, setActing] = useState(null);
    const query = useQuery({
        queryKey: [...adminKeys.all, "system"],
        queryFn: () => adminClient.getSystem(),
        ...QUERY_TIMES.live,
        refetchInterval: 60_000,
        refetchIntervalInBackground: false,
        retry: retryTransient,
    });
    const act = useMutation({
        mutationFn: ({ kind, id, reason }) => (kind === "retry" ? adminClient.retryDeadLetter({ id, reason }) : adminClient.resolveDeadLetter({ id, reason })),
        onSettled: () => queryClient.invalidateQueries({ queryKey: adminKeys.all }),
    });

    const updated = query.dataUpdatedAt ? formatTime(query.dataUpdatedAt) : null;
    const data = query.data;
    const actions = (
        <>
            {updated && <span className="text-xs text-muted-foreground">Updated {updated}</span>}
            <GrafanaLink url={data?.grafanaUrl} path="/dashboards" label="Grafana" />
            <Button variant="outline" size="sm" onClick={() => query.refetch()} disabled={query.isFetching} aria-label="Refresh system status">
                <LuRefreshCw aria-hidden="true" className={cn(query.isFetching && "animate-spin motion-reduce:animate-none")} />Refresh
            </Button>
        </>
    );

    if (query.isPending) return <><PageHeader title="System" actions={actions} /><div className="space-y-4"><Skeleton className="h-24 w-full rounded-lg" /><Skeleton className="h-40 w-full rounded-lg" /></div></>;
    if (query.isError || !data) {
        return <><PageHeader title="System" actions={actions} /><p className="rounded-lg border border-border p-4 text-sm">Couldn&apos;t load the system status. <button type="button" className="font-medium text-primary-ink hover:underline" onClick={() => query.refetch()}>Retry</button></p></>;
    }

    const { health, queue, outbox, database, grafanaUrl } = data;
    const openDeadLetters = data.deadLettersOpen ?? 0;
    const degraded = [["Database", health.database?.status], ["Cache", health.cache?.reachable ? "healthy" : "degraded"], ["Storage", health.storage?.status], ["Jobs", health.jobs?.status]]
        .filter(([, status]) => status && status !== "healthy").map(([name]) => name);
    const finding = degraded.length ? <Finding tone="critical">{`${degraded.join(", ")} ${degraded.length === 1 ? "is" : "are"} not healthy.`}</Finding>
        : openDeadLetters ? <Finding tone="attention">{`${formatNumber(openDeadLetters)} dead letter${openDeadLetters === 1 ? "" : "s"} open.`}</Finding>
        : <Finding tone="good">Every service answers and no job failed for good.</Finding>;

    return (
        <>
            <PageHeader title="System" description={finding} actions={actions}><StatusDot status={health.status} /></PageHeader>
            <Services health={health} />
            <h2 className="mb-2 text-sm font-semibold">Code-run queue</h2>
            <QueueStrip queue={queue} />

            <div className="space-y-4">
                <DeadLetters openCount={openDeadLetters} grafanaUrl={grafanaUrl} canResolve={can("ops.resolve")} onAct={setActing} />
                <Jobs jobs={data.jobs || []} inngestUrl={data.inngestUrl} />

                <div className="grid gap-4 @3xl:grid-cols-2">
                    <Panel title="Auth outbox">
                        <dl className="grid grid-cols-3 gap-4 text-sm">
                            <div><dt className="text-xs text-muted-foreground">Pending</dt><dd className="text-xl font-semibold tabular-nums">{formatNumber(outbox.pending)}</dd></div>
                            <div><dt className="text-xs text-muted-foreground">Retrying</dt><dd className="text-xl font-semibold tabular-nums">{formatNumber(outbox.retrying)}</dd></div>
                            <div><dt className="text-xs text-muted-foreground">Dead</dt><dd className={cn("text-xl font-semibold tabular-nums", outbox.dead > 0 && "text-destructive")}>{formatNumber(outbox.dead)}</dd></div>
                        </dl>
                        <p className="mt-3 text-xs text-muted-foreground">{outbox.oldest_pending_at ? `Oldest pending ${formatRelative(outbox.oldest_pending_at)}.` : "Nothing waiting to be sent."}</p>
                    </Panel>
                    <Panel title="Database connections" action={<GrafanaLink url={grafanaUrl} path="/d/codedev-database" />}>
                        <ul className="space-y-1.5 text-sm">
                            {database.connections.map((row) => (
                                <li key={row.state} className="flex justify-between gap-3"><span className="capitalize text-muted-foreground">{row.state}</span><span className="tabular-nums">{formatNumber(row.count)}</span></li>
                            ))}
                        </ul>
                    </Panel>
                </div>

                <div className="grid gap-4 @3xl:grid-cols-2">
                    <Panel title="Largest tables">
                        <ul className="divide-y divide-border text-sm">
                            {database.tables.map((table) => (
                                <li key={table.name} className="flex items-baseline justify-between gap-3 py-1.5 first:pt-0 last:pb-0">
                                    <span className="min-w-0 truncate font-mono text-xs">{table.name}</span>
                                    <span className="shrink-0 tabular-nums text-muted-foreground">{formatNumber(table.rows)} rows · {bytes(table.bytes)}</span>
                                </li>
                            ))}
                        </ul>
                    </Panel>
                    <Panel title="Most expensive statements">
                        {!database.statements ? (
                            <p className="text-sm text-muted-foreground">pg_stat_statements is not installed on this database.</p>
                        ) : (
                            <ul className="divide-y divide-border text-sm">
                                {database.statements.map((statement, index) => (
                                    <li key={index} className="space-y-0.5 py-2 first:pt-0 last:pb-0">
                                        <code className="block truncate font-mono text-xs" title={statement.query}>{statement.query}</code>
                                        <span className="block text-xs text-muted-foreground tabular-nums">{formatNumber(statement.calls)} calls · {statement.mean_ms} ms mean · {formatNumber(statement.total_ms)} ms total</span>
                                    </li>
                                ))}
                            </ul>
                        )}
                    </Panel>
                </div>
            </div>

            <ConfirmDialog
                open={Boolean(acting)}
                onOpenChange={(open) => !open && setActing(null)}
                title={acting?.kind === "retry" ? `Retry ${acting?.letter.kind}?` : `Resolve ${acting?.letter.kind}?`}
                description={acting?.kind === "retry"
                    ? (acting?.letter.source === "outbox" ? "The outbox row becomes pending and is sent again." : "The original event is sent to Inngest again with a new id.")
                    : "Marks it handled. Nothing is sent again."}
                confirmLabel={acting?.kind === "retry" ? "Retry" : "Resolve"}
                destructive={false}
                reasonLabel="Reason"
                onConfirm={(reason) => act.mutate({ kind: acting.kind, id: acting.letter.id, reason }, {
                    onSuccess: () => showAlert(200, acting.kind === "retry" ? "Sent again" : "Resolved"),
                    onError: (error) => showAlert(error?.status || 500, error?.message || "The change was not saved"),
                })}
            />
        </>
    );
}

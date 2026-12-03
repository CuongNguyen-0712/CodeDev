'use client';

import Link from "next/link";
import { useState } from "react";
import { useInfiniteQuery } from "@tanstack/react-query";

import { adminClient } from "@/clients/premium.client";
import { adminKeys } from "@/keys/admin.keys";
import BatchBar, { RowCheckbox, SelectAll, useSelection } from "@/components/admin/ui/batchBar";
import { useAdminBulkCancelRuns, useAdminCancelRun, useAdminExpireRuns } from "@/mutations/premium.mutation";
import { useApp } from "@/contexts/appContext";
import { QUERY_TIMES, retryTransient } from "@/lib/queryTimes";
import { useAdmin } from "@/components/admin/adminContext";
import { ConfirmDialog } from "@/components/admin/confirmDialog";
import PageHeader from "@/components/admin/shell/pageHeader";
import LoadMore from "@/components/admin/ui/loadMore";
import { EmptyLine } from "@/components/admin/ui/listSkeleton";
import { TableSkeleton } from "@/components/admin/ui/adminSkeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/shadcn/table";
import ListErrorLine from "@/components/admin/ui/listErrorLine";
import Panel from "@/components/admin/ui/panel";
import Toolbar from "@/components/admin/ui/toolbar";
import Finding, { plural } from "@/components/admin/ui/finding";
import StatusDot from "@/components/admin/ui/statusDot";
import { ScopeChip } from "@/components/admin/ui/scopeChip";
import TabBar from "@/components/admin/ui/tabBar";
import { useUrlFilters } from "@/components/admin/ui/useUrlFilters";
import DateRange, { urlDay } from "@/components/admin/ui/dateRange";
import ListSearch, { trim } from "@/components/admin/ui/listSearch";
import { formatDuration, formatNumber, formatRelative } from "@/components/admin/ui/format";
import { Button } from "@/components/shadcn/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/shadcn/select";
import RowAction from "@/components/admin/ui/rowAction";
import { cn } from "@/lib/utils";

import { LuX } from "react-icons/lu";

const TABS = [
    { key: "active", label: "Active" },
    { key: "failed", label: "Failed" },
    { key: "timeout", label: "Timed out or cancelled" },
    { key: "all", label: "Last 7 days" },
];
// The runner's languages (LANGUAGE_FILES in services/challenge.service.js); it has no SQL runner.
const LANGUAGES = ["javascript", "typescript", "python", "java", "c", "cpp", "go", "rust", "php", "kotlin", "csharp"];
const SLOW_WAIT_SEC = 60;

/** Queue per sandbox (the screen's signature element, docs/admin-panel-plan.md 5.5). */
export function QueueStrip({ queue }) {
    if (!queue?.length) {
        return <Panel label="Queue per sandbox" className="mb-6"><p className="text-sm text-muted-foreground">No run is waiting or running. The queue is clear.</p></Panel>;
    }
    return (
        <Panel bare label="Queue per sandbox" className="mb-6">
            <ul aria-label="Queue per sandbox" className="divide-y divide-border">
                {queue.map((lane) => {
                    const slow = lane.oldest_wait_sec > SLOW_WAIT_SEC;
                    return (
                        <li key={lane.sandbox} className="grid grid-cols-2 gap-3 px-5 py-3 text-sm @xl:grid-cols-[minmax(0,1.5fr)_repeat(4,minmax(0,1fr))]">
                            <span className="col-span-2 truncate font-mono text-xs @xl:col-span-1 @xl:self-center">{lane.sandbox}</span>
                            <span><span className="block text-xs text-muted-foreground">Queued</span><span className="tabular-nums">{formatNumber(lane.queued)}</span></span>
                            <span><span className="block text-xs text-muted-foreground">Running</span><span className="tabular-nums">{formatNumber(lane.running)}</span></span>
                            <span>
                                <span className="block text-xs text-muted-foreground">Oldest wait</span>
                                <span className={cn("tabular-nums", slow && "font-medium text-warning")}>{lane.queued ? formatDuration(lane.oldest_wait_sec) : "—"}{slow ? " · slow" : ""}</span>
                            </span>
                            <span><span className="block text-xs text-muted-foreground">Avg run (10 min)</span><span className="tabular-nums">{lane.avg_run_sec ? formatDuration(lane.avg_run_sec) : "—"}</span></span>
                        </li>
                    );
                })}
            </ul>
        </Panel>
    );
}

function RunRow({ run, canCancel, onCancel, selection }) {
    const active = run.status === "queued" || run.status === "running";
    return (
        <TableRow>
            {canCancel && (
                <TableCell className="w-10 pr-0 pl-4">
                    {active ? <RowCheckbox selection={selection} id={run.id} title={`run ${run.id}`} /> : <span className="block size-4" aria-hidden="true" />}
                </TableCell>
            )}
            <TableCell className="w-full max-w-0 px-4">
                <Link href={`/admin/runs/${encodeURIComponent(run.id)}`} aria-label={`Run …${run.id.slice(-8)}, ${run.challenge_title}`} title={`…${run.id.slice(-8)}`} className="block truncate rounded-sm font-medium hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">{run.challenge_title}</Link>
                <span className="block truncate text-xs text-muted-foreground @2xl:hidden">
                    {run.username} · {run.language} · {run.run_type === "submit" ? "submit" : "run"}{run.tests_total > 0 ? ` · ${run.tests_passed}/${run.tests_total} tests` : ""} · {formatRelative(run.queued_at)}
                </span>
            </TableCell>
            <TableCell className="px-4 @max-2xl:hidden">{run.username}</TableCell>
            <TableCell className="px-4 text-muted-foreground @max-2xl:hidden">{run.language} · {run.run_type === "submit" ? "submit" : "run"}</TableCell>
            <TableCell className="px-4"><StatusDot status={run.status} /></TableCell>
            <TableCell className="px-4 tabular-nums text-muted-foreground @max-3xl:hidden">{run.tests_total > 0 ? `${run.tests_passed} / ${run.tests_total}` : "-"}</TableCell>
            <TableCell className="px-4 text-muted-foreground @max-3xl:hidden">
                <span className="block">waited {formatDuration(run.waited_sec)}</span>
                <span className="block text-xs">{run.ran_sec != null ? `ran ${formatDuration(run.ran_sec)}` : "not started"}</span>
            </TableCell>
            <TableCell className="px-4 text-right text-muted-foreground @max-2xl:hidden">{formatRelative(run.queued_at)}</TableCell>
            {canCancel && (
                <TableCell className="px-2 text-right">
                    {active && <RowAction icon={LuX} label="Cancel" target={`run ${run.id}`} tone="danger" onClick={() => onCancel(run)} />}
                </TableCell>
            )}
        </TableRow>
    );
}

/** The runs screen's finding: runs stuck past the deadline first, then the week's failure share. */
function runFinding(expired, counts) {
    if (expired) return <Finding tone="attention">{`${plural(expired, "run")} past the deadline; the hourly sweeper closes them, or close them now.`}</Finding>;
    if (!counts?.all) return "No code run in the last 7 days.";
    const bad = (counts.failed || 0) + (counts.timed_out || 0);
    if (!bad) return <Finding tone="good">{`${plural(counts.all, "run")} in the last 7 days, none failed.`}</Finding>;
    return <Finding tone={bad / counts.all > 0.1 ? "attention" : undefined}>{`${formatNumber(bad)} of ${plural(counts.all, "run")} in the last 7 days failed or timed out.`}</Finding>;
}

export default function RunList() {
    const { can } = useAdmin();
    const { showAlert } = useApp();
    const [{ tab, language, type, user, challenge, from, to, q }, update] = useUrlFilters(
        { tab: TABS.map((item) => item.key), language: LANGUAGES, type: ["manual", "submit"], user: 40, challenge: 40, from: 10, to: 10, q: 100 },
        { tab: "active" },
    );
    const [cancelling, setCancelling] = useState(null);
    const [expiring, setExpiring] = useState(false);
    const cancelRun = useAdminCancelRun();
    const bulkCancel = useAdminBulkCancelRuns();
    const expireRuns = useAdminExpireRuns();

    // The Active tab lists current work: a date window does not apply to it (list and counts agree).
    const windowed = tab !== "active";
    const filters = { tab, language, type, user, challenge, from: windowed ? urlDay(from) : "", to: windowed ? urlDay(to) : "", q };
    const query = useInfiniteQuery({
        queryKey: adminKeys.runList(filters),
        queryFn: ({ pageParam }) => adminClient.listRuns({ ...filters, cursor: pageParam }),
        initialPageParam: null,
        getNextPageParam: (page) => page.nextCursor,
        ...QUERY_TIMES.live,
        // The active tab is the one watched while something is wrong: refresh it, only while visible.
        refetchInterval: tab === "active" ? 15_000 : false,
        refetchIntervalInBackground: false,
        retry: retryTransient,
    });

    const pages = query.data?.pages || [];
    const runs = pages.flatMap((page) => page.items);
    const first = pages[0];
    const expired = (first?.queue || []).reduce((sum, lane) => sum + lane.expired, 0);
    const cancellable = runs.filter((run) => run.status === "queued" || run.status === "running").map((run) => run.id);
    const selection = useSelection(`${tab}|${language}|${type}|${user}|${challenge}|${from}|${to}|${q}`, cancellable);
    const fail = (error) => showAlert(error?.status || 500, error?.message || "The change was not saved");

    return (
        <>
            <PageHeader
                title="Runs"
                description={first ? runFinding(expired, first.counts) : undefined}
                actions={expired > 0 && can("ops.resolve") && <Button variant="outline" size="sm" onClick={() => setExpiring(true)}>Close expired runs</Button>}
            />

            <QueueStrip queue={first?.queue} />

            <TabBar tabs={TABS} value={tab} onChange={(key) => update({ tab: key })} counts={first?.counts} label="Run state" />

            <Toolbar
                active={[language, type, user, challenge, windowed && (from || to)].filter(Boolean).length}
                search={<ListSearch className="" value={q} normalize={trim} onChange={(value) => update({ q: value })} label="Search by run id" delay={300} />}
                filters={<>
                {user && <ScopeChip kind="Learner" label={runs[0]?.username ?? user} onClear={() => update({ user: "" })} />}
                {challenge && <ScopeChip kind="Challenge" label={runs[0]?.challenge_title ?? challenge} onClear={() => update({ challenge: "" })} />}
                <Select value={language || "any"} onValueChange={(value) => update({ language: value === "any" ? "" : value })}>
                    <SelectTrigger className="w-40" aria-label="Filter by language"><SelectValue /></SelectTrigger>
                    <SelectContent>
                        <SelectItem value="any">Any language</SelectItem>
                        {LANGUAGES.map((code) => <SelectItem key={code} value={code}>{code}</SelectItem>)}
                    </SelectContent>
                </Select>
                <Select value={type || "any"} onValueChange={(value) => update({ type: value === "any" ? "" : value })}>
                    <SelectTrigger className="w-36" aria-label="Filter by kind"><SelectValue /></SelectTrigger>
                    <SelectContent>
                        <SelectItem value="any">Runs and submits</SelectItem>
                        <SelectItem value="manual">Runs</SelectItem>
                        <SelectItem value="submit">Submits</SelectItem>
                    </SelectContent>
                </Select>
                {windowed && <DateRange id="runs-queued" label="Queued" from={filters.from} to={filters.to} onChange={update} />}
                </>}
            />

            <Panel bare label="Runs" busy={query.isPending}>
                {query.isPending ? (
                    <TableSkeleton bare rows={6} columns={6} label="Loading runs" />
                ) : query.isError ? (
                    <ListErrorLine noun="runs" onRetry={() => query.refetch()} />
                ) : runs.length === 0 ? (
                    <EmptyLine>{q || (tab !== "active" && (from || to || user || challenge)) ? "No run matches this search or these filters." : tab === "active" ? "No run is waiting or running." : "No run in this state in the last 7 days."}</EmptyLine>
                ) : (
                    <>
                    {can("coderun.cancel") && cancellable.length > 0 && <SelectAll selection={selection} ids={cancellable} />}
                    <Table variant="admin">
                        <TableHeader>
                            <TableRow>
                                {can("coderun.cancel") && <TableHead scope="col" className="w-10 pr-0 pl-4"><span className="sr-only">Select</span></TableHead>}
                                <TableHead scope="col" className="px-4">Challenge</TableHead>
                                <TableHead scope="col" className="px-4 @max-2xl:hidden">Learner</TableHead>
                                <TableHead scope="col" className="px-4 @max-2xl:hidden">Language</TableHead>
                                <TableHead scope="col" className="px-4">Status</TableHead>
                                <TableHead scope="col" className="px-4 @max-3xl:hidden">Tests</TableHead>
                                <TableHead scope="col" className="px-4 @max-3xl:hidden">Timing</TableHead>
                                <TableHead scope="col" className="px-4 text-right @max-2xl:hidden">Queued</TableHead>
                                {can("coderun.cancel") && <TableHead scope="col" className="px-2"><span className="sr-only">Actions</span></TableHead>}
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {runs.map((run) => <RunRow key={run.id} run={run} canCancel={can("coderun.cancel")} onCancel={setCancelling} selection={selection} />)}
                        </TableBody>
                    </Table>
                    </>
                )}
            </Panel>

            <BatchBar
                selection={selection}
                actions={can("coderun.cancel") ? [{ key: "cancel", label: "Cancel", title: "Cancel", reason: true, destructive: true, description: "The runs stop. No attempt is used; the learners can run them again." }] : []}
                run={(_action, ids, reason) => bulkCancel.mutateAsync({ ids, reason })}
            />

            {runs.length > 0 && (
                <LoadMore shown={runs.length} hasMore={query.hasNextPage} loading={query.isFetchingNextPage} onMore={() => query.fetchNextPage()} />
            )}

            <ConfirmDialog
                open={Boolean(cancelling)}
                onOpenChange={(open) => !open && setCancelling(null)}
                title="Cancel this run?"
                description={cancelling ? `${cancelling.username}'s ${cancelling.run_type === "submit" ? "submission" : "run"} of ${cancelling.challenge_title} stops. No attempt is used; they can run it again.` : ""}
                confirmLabel="Cancel run"
                reasonLabel="Reason"
                onConfirm={(reason) => cancelRun.mutate({ runId: cancelling.id, reason }, { onSuccess: () => showAlert(200, "Run cancelled"), onError: fail })}
            />
            <ConfirmDialog
                open={expiring}
                onOpenChange={setExpiring}
                title={`Close ${formatNumber(expired)} expired run${expired === 1 ? "" : "s"}?`}
                description="Queued runs become cancelled and running ones timed out, as the hourly sweeper would. Learners keep their attempts."
                confirmLabel="Close expired runs"
                reasonLabel="Reason"
                onConfirm={(reason) => expireRuns.mutate({ reason }, { onSuccess: (result) => showAlert(200, `${formatNumber(result.closed)} closed`), onError: fail })}
            />
        </>
    );
}

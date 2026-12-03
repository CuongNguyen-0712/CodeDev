'use client';

import Link from "next/link";
import { useState } from "react";
import { useInfiniteQuery } from "@tanstack/react-query";

import { adminClient } from "@/clients/premium.client";
import { adminKeys } from "@/keys/admin.keys";
import { QUERY_TIMES, retryTransient } from "@/lib/queryTimes";
import PageHeader from "@/components/admin/shell/pageHeader";
import { useUrlFilters } from "@/components/admin/ui/useUrlFilters";
import ExportLink from "@/components/admin/ui/exportLink";
import { formatDateTime, formatNumber } from "@/components/admin/ui/format";
import { Button } from "@/components/shadcn/button";
import DetailSheet from "@/components/admin/ui/detailSheet";
import { cn } from "@/lib/utils";
import { plural } from "@/components/admin/ui/finding";
import LoadMore from "@/components/admin/ui/loadMore";
import Panel from "@/components/admin/ui/panel";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/shadcn/table";
import ListErrorLine from "@/components/admin/ui/listErrorLine";
import { EmptyLine } from "@/components/admin/ui/listSkeleton";
import { TableSkeleton } from "@/components/admin/ui/adminSkeleton";
import ListSearch from "@/components/admin/ui/listSearch";
import DateRange, { urlDay } from "@/components/admin/ui/dateRange";

const RANGES = [{ key: "1h", label: "1 hour" }, { key: "24h", label: "24 hours" }, { key: "7d", label: "7 days" }, { key: "30d", label: "30 days" }, { key: "all", label: "All" }];
const TARGET_LINKS = {
    user: (id) => `/admin/users/${encodeURIComponent(id)}`,
    code_run: (id) => `/admin/runs/${encodeURIComponent(id)}`,
    course: (id) => `/admin/courses/${encodeURIComponent(id)}`,
    order: (id) => `/admin/orders?q=${encodeURIComponent(id)}`,
    announcement: () => "/admin/announcements",
    post: () => "/admin/blog",
    challenge: (id) => `/admin/challenges?q=${encodeURIComponent(id)}`,
};

// A row header inside an admin table: undo the column-header look (muted ground, sticky) the variant gives every th.
const ROW_HEAD = "h-auto py-1.5 align-top font-mono text-xs font-normal whitespace-normal group-data-[variant=admin]/table:bg-transparent group-data-[variant=admin]/table:text-foreground group-data-[sticky=true]/table:md:static";

const show = (value) => (value === undefined ? "—" : typeof value === "object" ? JSON.stringify(value) : String(value));

/** The audit screen's finding: volume over the facet window and where most of it went. */
function auditFinding(facets, range, custom) {
    const total = facets.actions.reduce((sum, item) => sum + item.count, 0);
    const target = facets.targets?.[0];
    const actor = facets.actors?.[0];
    // The facets are counted over the range the list shows (db/adminAudit.db.js).
    const window = custom ? "in the chosen dates" : range === "all" ? "in all" : `in the last ${RANGES.find((item) => item.key === range)?.label || "7 days"}`;
    return `${plural(total, "change")} ${window}${target ? `, most often to ${target.value} (${formatNumber(target.count)})` : ""}${actor ? `, most by ${actor.value}` : ""}.`;
}

const FACET_ROWS = 8;

function FilterGroup({ title, items, value, onChange }) {
    const [all, setAll] = useState(false);
    if (!items?.length) return null;
    // Test data adds dozens of one-off values: show the top few, and always the one that is selected.
    const shown = all ? items : items.filter((item, index) => index < FACET_ROWS || item.value === value);
    return (
        <div className="space-y-1">
            <h3 className="px-2 text-sm font-medium text-muted-foreground">{title}</h3>
            <ul className="list-none">
                {shown.map((item) => (
                    <li key={item.value}>
                        <button
                            type="button"
                            aria-pressed={value === item.value}
                            onClick={() => onChange(value === item.value ? "" : item.value)}
                            className={cn(
                                "flex w-full items-center justify-between gap-2 rounded-md px-2 py-1 text-left text-sm focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                                value === item.value ? "bg-muted font-medium" : "text-muted-foreground hover:text-foreground"
                            )}
                        >
                            <span className="truncate">{item.value}</span>
                            <span className="tabular-nums text-xs">{formatNumber(item.count)}</span>
                        </button>
                    </li>
                ))}
            </ul>
            {items.length > FACET_ROWS && (
                <button type="button" onClick={() => setAll(!all)} className="rounded-md px-2 py-1 text-xs text-primary-ink hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
                    {all ? "Show fewer" : `Show all ${items.length}`}
                </button>
            )}
        </div>
    );
}

/** Before / after by key, changed keys marked (docs/admin-panel-plan.md 5.5). */
function Diff({ before, after }) {
    const keys = [...new Set([...Object.keys(before || {}), ...Object.keys(after || {})])];
    if (keys.length === 0) return <p className="text-sm text-muted-foreground">No values recorded for this entry.</p>;
    return (
        <Table variant="admin" className="table-fixed">
            <TableHeader>
                <TableRow className="hover:bg-transparent"><TableHead className="w-1/4">Field</TableHead><TableHead>Before</TableHead><TableHead>After</TableHead></TableRow>
            </TableHeader>
            <TableBody>
                {keys.map((key) => {
                    const changed = show(before?.[key]) !== show(after?.[key]);
                    return (
                        <TableRow key={key} className={changed ? "bg-warning-soft/40" : ""}>
                            <TableHead scope="row" className={ROW_HEAD}>{key}{changed && <span className="sr-only"> (changed)</span>}</TableHead>
                            <TableCell className="py-1.5 font-mono text-xs break-words whitespace-normal">{show(before?.[key])}</TableCell>
                            <TableCell className="py-1.5 font-mono text-xs break-words whitespace-normal">{show(after?.[key])}</TableCell>
                        </TableRow>
                    );
                })}
            </TableBody>
        </Table>
    );
}

export default function AuditPage() {
    const [urlFilters, update] = useUrlFilters({ range: RANGES.map((item) => item.key), actor: 255, action: 60, target: 40, targetId: 100, q: 100, from: 10, to: 10 }, { range: "7d" });
    const filters = { ...urlFilters, from: urlDay(urlFilters.from), to: urlDay(urlFilters.to) };
    const custom = Boolean(filters.from || filters.to);
    const [open, setOpen] = useState(null);
    const query = useInfiniteQuery({
        queryKey: [...adminKeys.audit(), filters],
        queryFn: ({ pageParam }) => adminClient.getAudit({ ...filters, before: pageParam }),
        initialPageParam: null,
        getNextPageParam: (page) => page.nextBefore,
        ...QUERY_TIMES.live,
        retry: retryTransient,
    });
    const pages = query.data?.pages || [];
    const entries = pages.flatMap((page) => page.items);
    const facets = pages[0]?.facets;
    const filtered = Boolean(filters.actor || filters.action || filters.target || filters.targetId || filters.q || filters.from || filters.to);
    const clear = () => update({ actor: "", action: "", target: "", targetId: "", q: "", from: "", to: "" });
    const facetGroups = (
        <>
            <FilterGroup title="Action" items={facets?.actions} value={filters.action} onChange={(value) => update({ action: value })} />
            <FilterGroup title="Target" items={facets?.targets} value={filters.target} onChange={(value) => update({ target: value })} />
            <FilterGroup title="Actor" items={facets?.actors} value={filters.actor} onChange={(value) => update({ actor: value })} />
        </>
    );

    return (
        <>
            <PageHeader
                title="Audit"
                description={facets?.actions?.length ? auditFinding(facets, filters.range, custom) : "Every privileged change, newest first. The log is append-only."}
                actions={<>{filtered && <Button variant="outline" size="sm" onClick={clear}>Clear filters</Button>}<ExportLink kind="audit" filters={filters} /></>}
            />
            <div className="grid gap-4 @3xl:grid-cols-[14rem_minmax(0,1fr)] @3xl:gap-6">
                {/* From @3xl the screen is a frame: filters scroll on their own, the table scrolls under a fixed header, "Load older" stays below it. */}
                <aside className="space-y-5 @3xl:max-h-[calc(100dvh-12rem)] @3xl:overflow-y-auto @3xl:pr-1" aria-label="Filters">
                    <ListSearch value={filters.q} onChange={(value) => update({ q: value })} label="Action, target id or actor" delay={300} />
                    <div className="space-y-1">
                        <h3 className="px-2 text-sm font-medium text-muted-foreground">Time</h3>
                        <div className="flex flex-wrap gap-1 px-1">
                            {RANGES.map((range) => (
                                <button
                                    key={range.key}
                                    type="button"
                                    aria-pressed={!custom && filters.range === range.key}
                                    onClick={() => update({ range: range.key, from: "", to: "" })}
                                    className={cn("rounded-md px-2 py-1.5 text-xs focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none", !custom && filters.range === range.key ? "bg-foreground text-background" : "text-muted-foreground hover:text-foreground")}
                                >
                                    {range.label}
                                </button>
                            ))}
                        </div>
                        {/* Choosing a date drops the preset from the URL; the server ignores range when from / to are set. */}
                        <div className="px-1 pt-1">
                            <DateRange id="audit-date" label="Custom dates" stacked from={filters.from} to={filters.to} onChange={(patch) => update({ ...patch, range: "" })} />
                        </div>
                    </div>
                    {/* Below lg the facet lists fold away so the log itself is on the first screen. */}
                    <details className="group rounded-md @3xl:hidden">
                        <summary className="cursor-pointer rounded-md px-2 py-1.5 text-sm font-medium focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
                            Filter by action, target or actor
                        </summary>
                        <div className="mt-3 space-y-5">{facetGroups}</div>
                    </details>
                    <div className="hidden space-y-5 @3xl:block">{facetGroups}</div>
                    {filters.targetId && <p className="px-2 text-xs text-muted-foreground">Only <span className="font-mono">{filters.targetId}</span></p>}
                </aside>

                <Panel
                    bare
                    label="Audit entries"
                    busy={query.isPending}
                    className="min-w-0 overflow-hidden"
                    footer={entries.length > 0 && (
                        <LoadMore className="" shown={entries.length} hasMore={query.hasNextPage} loading={query.isFetchingNextPage} onMore={() => query.fetchNextPage()} label="Load older" />
                    )}
                >
                    {query.isPending ? (
                        <TableSkeleton bare rows={8} columns={5} label="Loading the audit log" />
                    ) : query.isError ? (
                        <ListErrorLine noun="audit log" onRetry={() => query.refetch()} />
                    ) : entries.length === 0 ? (
                        <EmptyLine>
                            No entry matches these filters.{" "}
                            {filtered && <button type="button" className="font-medium text-primary-ink hover:underline" onClick={clear}>Clear filters</button>}
                        </EmptyLine>
                    ) : (
                        <Table variant="admin" stickyHead containerClassName="md:max-h-[calc(100dvh-16rem)]">
                            <TableHeader>
                                <TableRow>
                                    <TableHead scope="col" className="px-4 @max-2xl:hidden">When</TableHead>
                                    <TableHead scope="col" className="px-4">Action</TableHead>
                                    <TableHead scope="col" className="px-4 @max-2xl:hidden">Actor</TableHead>
                                    <TableHead scope="col" className="px-4">Target</TableHead>
                                    <TableHead scope="col" className="px-4 @max-3xl:hidden">Reason</TableHead>
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {entries.map((entry) => (
                                    <TableRow key={entry.id} onClick={() => setOpen(entry)} className="cursor-pointer">
                                        <TableCell className="px-4 text-xs text-muted-foreground tabular-nums @max-2xl:hidden"><time dateTime={entry.created_at}>{formatDateTime(entry.created_at, { seconds: true })}</time></TableCell>
                                        <TableCell className="px-4">
                                            <button type="button" onClick={(event) => { event.stopPropagation(); setOpen(entry); }} className="rounded-sm font-mono text-xs hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">{entry.action}</button>
                                            <span className="block truncate text-xs text-muted-foreground @2xl:hidden">{entry.actor || "system"} · {formatDateTime(entry.created_at)}</span>
                                        </TableCell>
                                        <TableCell className="px-4 text-muted-foreground @max-2xl:hidden">{entry.actor || "system"}</TableCell>
                                        <TableCell className="w-full max-w-0 px-4"><span className="block truncate" title={`${entry.target_type} ${entry.target_id}`}>{entry.target_type} <span className="font-mono text-xs">{entry.target_id}</span></span></TableCell>
                                        <TableCell className="max-w-64 px-4 text-muted-foreground @max-3xl:hidden"><span className="block truncate">{entry.reason ? `“${entry.reason}”` : "-"}</span></TableCell>
                                    </TableRow>
                                ))}
                            </TableBody>
                        </Table>
                    )}
                </Panel>
            </div>

            <DetailSheet
                open={Boolean(open)}
                onOpenChange={(value) => !value && setOpen(null)}
                title={open?.action}
                description={open && <>{formatDateTime(open.created_at, { seconds: true })} by {open.actor || "system"}</>}
            >
                {open && (
                    <>
                        <dl className="grid grid-cols-[7rem_minmax(0,1fr)] gap-y-2 text-sm">
                            <dt className="text-muted-foreground">Target</dt>
                            <dd className="min-w-0 break-words">
                                {open.target_type} <span className="font-mono text-xs">{open.target_id}</span>
                                {TARGET_LINKS[open.target_type] && <> · <Link href={TARGET_LINKS[open.target_type](open.target_id)} className="text-primary-ink hover:underline">Open</Link></>}
                                {" · "}<button type="button" className="text-primary-ink hover:underline" onClick={() => { update({ target: open.target_type, targetId: open.target_id }); setOpen(null); }}>Only this target</button>
                            </dd>
                            <dt className="text-muted-foreground">Reason</dt><dd className="break-words">{open.reason || "—"}</dd>
                            <dt className="text-muted-foreground">IP address</dt><dd className="font-mono text-xs">{open.ip_address || "—"}</dd>
                        </dl>
                        <Diff before={open.before} after={open.after} />
                    </>
                )}
            </DetailSheet>
        </>
    );
}

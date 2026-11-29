'use client';

import { useState } from "react";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";

import { adminClient } from "@/clients/premium.client";
import { adminKeys } from "@/keys/admin.keys";
import { useAdminUpdateChallenge } from "@/mutations/premium.mutation";
import { useApp } from "@/contexts/appContext";
import { QUERY_TIMES, retryTransient } from "@/lib/queryTimes";
import { useAdmin } from "@/components/admin/adminContext";
import { ConfirmDialog } from "@/components/admin/confirmDialog";
import StatusDot from "@/components/admin/ui/statusDot";
import Panel from "@/components/admin/ui/panel";
import Toolbar from "@/components/admin/ui/toolbar";
import { formatNumber } from "@/components/admin/ui/format";
import { Badge } from "@/components/shadcn/badge";
import { Button } from "@/components/shadcn/button";
import { Field, FieldLabel } from "@/components/shadcn/field";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/shadcn/select";
import RowAction from "@/components/admin/ui/rowAction";
import ListSearch from "@/components/admin/ui/listSearch";
import ListErrorLine from "@/components/admin/ui/listErrorLine";
import ListSkeleton, { EmptyLine } from "@/components/admin/ui/listSkeleton";
import { Input } from "@/components/shadcn/input";

import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/shadcn/sheet";

import { LuListChecks, LuPencil } from "react-icons/lu";

const STATUSES = [
    { value: "open", label: "Open" },
    { value: "coming_soon", label: "Coming soon" },
    { value: "closed", label: "Closed" },
];
const STATUS_DOT = { open: "completed", coming_soon: "queued", closed: "archived" };

const percent = (value) => (value == null ? "-" : `${Math.round(value * 100)}%`);

/** Test cases of one challenge, hidden ones included; fetched (and audited) only when the sheet opens. */
function TestCases({ challenge, onClose }) {
    const tests = useQuery({
        queryKey: adminKeys.challengeTests(challenge?.id),
        queryFn: () => adminClient.getChallengeTests(challenge.id),
        enabled: Boolean(challenge),
        gcTime: 0,
        retry: false,
    });
    return (
        <Sheet open={Boolean(challenge)} onOpenChange={(value) => !value && onClose()}>
            <SheetContent className="w-full overflow-y-auto sm:max-w-xl">
                <SheetHeader>
                    <SheetTitle className="text-base">{challenge?.title}</SheetTitle>
                    <SheetDescription>Read-only. Opening this list is written to the audit log.</SheetDescription>
                </SheetHeader>
                <div className="space-y-3 px-4 pb-4 text-sm">
                    {tests.isPending && <p className="text-muted-foreground">Loading test cases...</p>}
                    {tests.isError && <p>Couldn&apos;t load the test cases. {tests.error?.message}</p>}
                    {tests.data?.length === 0 && <p className="text-muted-foreground">This challenge has no test cases.</p>}
                    {tests.data?.map((test, index) => (
                        <div key={test.id} className="space-y-1 rounded-md border border-border p-3">
                            <div className="flex flex-wrap items-center gap-2">
                                <span className="font-medium">{test.name || `Test ${index + 1}`}</span>
                                {test.hidden ? <Badge variant="muted">Hidden</Badge> : <Badge variant="success">Visible</Badge>}
                                {test.sample && <Badge variant="muted">Sample</Badge>}
                                <span className="text-xs text-muted-foreground">score {test.score}</span>
                            </div>
                            <p className="text-xs text-muted-foreground">Input</p>
                            <pre className="overflow-x-auto whitespace-pre-wrap rounded bg-muted p-2 text-xs">{test.input ?? ""}</pre>
                            <p className="text-xs text-muted-foreground">Expected output</p>
                            <pre className="overflow-x-auto whitespace-pre-wrap rounded bg-muted p-2 text-xs">{test.expected}</pre>
                        </div>
                    ))}
                </div>
            </SheetContent>
        </Sheet>
    );
}

/**
 * Status, publishing and points of challenges (docs/admin-panel-plan.md 04): one course when
 * `courseId` is set (course detail), every course otherwise. `kpis` (challenge id -> KPI row) fills
 * the pass-rate columns; `type` / `status` filter on the server.
 */
export default function ChallengeManager({ courseId, type = "", status = "", difficulty = "", q, onSearch, kpis = null }) {
    const { can } = useAdmin();
    const { showAlert } = useApp();
    const [editing, setEditing] = useState(null);
    const [draft, setDraft] = useState(null);
    // The Challenges screen keeps the search in the URL (q, onSearch); course detail keeps it local.
    const [localSearch, setLocalSearch] = useState("");
    const search = onSearch ? q || "" : localSearch;
    const setSearch = onSearch || setLocalSearch;
    const [viewing, setViewing] = useState(null);
    const update = useAdminUpdateChallenge();
    const filters = { course: courseId || undefined, type: type || undefined, status: status || undefined, difficulty: difficulty || undefined, q: search.trim() || undefined };
    const query = useInfiniteQuery({
        queryKey: adminKeys.challenges(filters),
        queryFn: ({ pageParam }) => adminClient.getChallenges({ ...filters, cursor: pageParam || undefined }),
        initialPageParam: null,
        getNextPageParam: (page) => page.nextCursor,
        placeholderData: (previous) => previous,
        ...QUERY_TIMES.live,
        retry: retryTransient,
    });

    const open = (challenge) => {
        setEditing(challenge);
        setDraft({ status: challenge.status, isPublished: challenge.is_published, points: String(challenge.points ?? 0) });
    };

    const rows = query.data?.pages.flatMap((page) => page.items) ?? [];
    const showCourse = !courseId;
    const canAct = can("challenge.update") || can("submission.read");
    return (
        <>
            <Toolbar search={<ListSearch className="" value={search} onChange={setSearch} label="Search challenges by title or id" delay={300} />} />
            <Panel bare label="Challenges" busy={query.isPending} className="overflow-hidden" footer={query.hasNextPage && !query.isPlaceholderData && (
                <div className="flex items-center justify-center gap-3">
                    <Button variant="outline" size="sm" disabled={query.isFetchingNextPage} onClick={() => query.fetchNextPage()}>
                        {query.isFetchingNextPage ? "Loading…" : "Load more"}
                    </Button>
                </div>
            )}>
                {query.isPending ? (
                    <ul className="divide-y divide-border"><ListSkeleton /></ul>
                ) : query.isError ? (
                    <ListErrorLine noun="challenges" onRetry={() => query.refetch()} />
                ) : rows.length === 0 ? (
                    <EmptyLine>{search.trim() || type || status || difficulty ? "No challenge matches these filters." : "No challenges."}</EmptyLine>
                ) : (
                    <ul className="divide-y divide-border">
                        {rows.map((challenge) => {
                            const kpi = kpis?.get(challenge.id);
                            const state = <StatusDot status={STATUS_DOT[challenge.status]} label={STATUSES.find((s) => s.value === challenge.status)?.label} />;
                            const published = challenge.is_published ? <Badge variant="success">Published</Badge> : <Badge variant="muted">Hidden</Badge>;
                            return (
                                <li key={challenge.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 px-4 py-3 @xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_auto]">
                                    <span className="min-w-0">
                                        <span className="block truncate font-medium">{challenge.title}</span>
                                        <span className="block truncate text-sm text-muted-foreground">{showCourse ? `${challenge.course_title} · ` : ""}{challenge.lesson_title ? `${challenge.lesson_title} · ` : ""}{challenge.type} · {challenge.difficulty}</span>
                                    </span>
                                    <span className="hidden items-center gap-3 @xl:flex">{state}{published}</span>
                                    <span className="flex items-center justify-end gap-3 text-right text-sm">
                                        <span className="space-y-0.5">
                                            <span className="block @xl:hidden">{state}</span>
                                            <span className="block @xl:hidden">{published}</span>
                                            <span className="block tabular-nums">{formatNumber(challenge.points)} pts</span>
                                            {kpi && <span className="block text-xs text-muted-foreground tabular-nums">{percent(kpi.passRate)} pass · {kpi.avgAttemptsToPass ?? "-"} attempts</span>}
                                        </span>
                                        {canAct && (
                                            <span className="flex shrink-0">
                                                {can("submission.read") && <RowAction icon={LuListChecks} label="Test cases (audited)" target={challenge.title} onClick={() => setViewing(challenge)} />}
                                                {can("challenge.update") && <RowAction icon={LuPencil} label="Edit" target={challenge.title} tone="primary" onClick={() => open(challenge)} />}
                                            </span>
                                        )}
                                    </span>
                                </li>
                            );
                        })}
                    </ul>
                )}
            </Panel>
            <TestCases challenge={viewing} onClose={() => setViewing(null)} />

            <ConfirmDialog
                open={Boolean(editing)}
                onOpenChange={(value) => !value && setEditing(null)}
                title={editing ? `Change ${editing.title}` : ""}
                description="Learners see the new status at once. Points apply to rewards granted from now on."
                confirmLabel="Save changes"
                destructive={false}
                reasonLabel="Reason"
                validate={() => (draft && (!/^\d{1,5}$/.test(draft.points) || Number(draft.points) > 10000) ? "Points must be a whole number from 0 to 10,000." : null)}
                onConfirm={(reason) => update.mutate(
                    { challengeId: editing.id, status: draft.status, isPublished: draft.isPublished, points: Number(draft.points), reason },
                    {
                        onSuccess: () => { showAlert(200, "Challenge updated"); query.refetch(); },
                        onError: (error) => showAlert(error?.status || 500, error?.message || "The challenge was not updated"),
                    }
                )}
            >
                {draft && (
                    <div className="grid gap-4 @xl:grid-cols-3">
                        <Field>
                            <FieldLabel htmlFor="challenge-status">Status</FieldLabel>
                            <Select value={draft.status} onValueChange={(value) => setDraft({ ...draft, status: value })}>
                                <SelectTrigger id="challenge-status"><SelectValue /></SelectTrigger>
                                <SelectContent>{STATUSES.map((s) => <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>)}</SelectContent>
                            </Select>
                        </Field>
                        <Field>
                            <FieldLabel htmlFor="challenge-published">Published</FieldLabel>
                            <Select value={draft.isPublished ? "yes" : "no"} onValueChange={(value) => setDraft({ ...draft, isPublished: value === "yes" })}>
                                <SelectTrigger id="challenge-published"><SelectValue /></SelectTrigger>
                                <SelectContent><SelectItem value="yes">Yes</SelectItem><SelectItem value="no">No</SelectItem></SelectContent>
                            </Select>
                        </Field>
                        <Field>
                            <FieldLabel htmlFor="challenge-points">Points</FieldLabel>
                            <Input
                                id="challenge-points"
                                inputMode="numeric"
                                value={draft.points}
                                onChange={(event) => setDraft({ ...draft, points: event.target.value })}
                                className="text-right tabular-nums"
                            />
                        </Field>
                    </div>
                )}
            </ConfirmDialog>
        </>
    );
}

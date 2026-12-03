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
import { Field, FieldLabel } from "@/components/shadcn/field";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/shadcn/select";
import RowAction from "@/components/admin/ui/rowAction";
import ListSearch from "@/components/admin/ui/listSearch";
import ListErrorLine from "@/components/admin/ui/listErrorLine";
import { EmptyLine } from "@/components/admin/ui/listSkeleton";
import { TableSkeleton } from "@/components/admin/ui/adminSkeleton";
import LoadMore from "@/components/admin/ui/loadMore";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/shadcn/table";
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
            <Panel bare label="Challenges" busy={query.isPending} className="overflow-hidden" footer={rows.length > 0 && !query.isPlaceholderData && <LoadMore className="" shown={rows.length} hasMore={query.hasNextPage} loading={query.isFetchingNextPage} onMore={() => query.fetchNextPage()} />}>
                {query.isPending ? (
                    <TableSkeleton bare rows={8} columns={5} label="Loading challenges" />
                ) : query.isError ? (
                    <ListErrorLine noun="challenges" onRetry={() => query.refetch()} />
                ) : rows.length === 0 ? (
                    <EmptyLine>{search.trim() || type || status || difficulty ? "No challenge matches these filters." : "No challenges."}</EmptyLine>
                ) : (
                    <Table variant="admin">
                        <TableHeader>
                            <TableRow>
                                <TableHead scope="col" className="px-4">Challenge</TableHead>
                                {showCourse && <TableHead scope="col" className="px-4 @max-3xl:hidden">Course</TableHead>}
                                <TableHead scope="col" className="px-4 @max-2xl:hidden">Type</TableHead>
                                <TableHead scope="col" className="px-4">Status</TableHead>
                                <TableHead scope="col" className="px-4 text-right @max-xl:hidden">Points</TableHead>
                                <TableHead scope="col" className="px-4 text-right @max-3xl:hidden">Pass rate</TableHead>
                                {canAct && <TableHead scope="col" className="px-2"><span className="sr-only">Actions</span></TableHead>}
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {rows.map((challenge) => {
                                const kpi = kpis?.get(challenge.id);
                                return (
                                    <TableRow key={challenge.id}>
                                        <TableCell className="w-full max-w-0 px-4">
                                            <span className="block truncate font-medium">{challenge.title}</span>
                                            <span className="block truncate text-xs text-muted-foreground">{challenge.lesson_title ? `${challenge.lesson_title} · ` : ""}<span className="capitalize">{challenge.difficulty}</span><span className="@2xl:hidden"> · {challenge.type}</span></span>
                                            <span className="block truncate text-xs text-muted-foreground @3xl:hidden">{showCourse && challenge.course_title ? `${challenge.course_title} · ` : ""}{formatNumber(challenge.points)} pts{kpi ? ` · ${percent(kpi.passRate)} pass` : ""}</span>
                                        </TableCell>
                                        {showCourse && <TableCell className="max-w-48 px-4 text-muted-foreground @max-3xl:hidden"><span className="block truncate">{challenge.course_title}</span></TableCell>}
                                        <TableCell className="px-4 text-muted-foreground @max-2xl:hidden">{challenge.type}</TableCell>
                                        <TableCell className="px-4">
                                            <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                                                <StatusDot status={STATUS_DOT[challenge.status]} label={STATUSES.find((s) => s.value === challenge.status)?.label} />
                                                {challenge.is_published ? <Badge variant="success">Published</Badge> : <Badge variant="muted">Hidden</Badge>}
                                            </span>
                                        </TableCell>
                                        <TableCell className="px-4 text-right tabular-nums @max-xl:hidden">{formatNumber(challenge.points)} pts</TableCell>
                                        <TableCell className="px-4 text-right tabular-nums text-muted-foreground @max-3xl:hidden">{kpi ? <>{percent(kpi.passRate)}<span className="block text-xs">{kpi.avgAttemptsToPass ?? "-"} attempts</span></> : "-"}</TableCell>
                                        {canAct && (
                                            <TableCell className="px-2 text-right">
                                                <span className="flex justify-end">
                                                    {can("submission.read") && <RowAction icon={LuListChecks} label="Test cases (audited)" target={challenge.title} onClick={() => setViewing(challenge)} />}
                                                    {can("challenge.update") && <RowAction icon={LuPencil} label="Edit" target={challenge.title} tone="primary" onClick={() => open(challenge)} />}
                                                </span>
                                            </TableCell>
                                        )}
                                    </TableRow>
                                );
                            })}
                        </TableBody>
                    </Table>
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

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
import { formatNumber } from "@/components/admin/ui/format";
import { Badge } from "@/components/shadcn/badge";
import { Button } from "@/components/shadcn/button";
import { Field, FieldLabel } from "@/components/shadcn/field";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/shadcn/select";
import RowAction from "@/components/admin/ui/rowAction";
import ListSearch from "@/components/admin/ui/listSearch";
import { TableSkeleton } from "@/components/admin/ui/adminSkeleton";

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

    if (query.isPending) return <TableSkeleton rows={6} columns={5} label="Loading challenges" />;
    if (query.isError) return <p className="text-sm">Couldn&apos;t load the challenges. <button type="button" className="font-medium text-primary-ink hover:underline" onClick={() => query.refetch()}>Retry</button></p>;

    const rows = query.data.pages.flatMap((page) => page.items);
    const showCourse = !courseId;
    return (
        <>
            <ListSearch value={search} onChange={setSearch} label="Search challenges by title or id" delay={300} />
            <div tabIndex={rows.length ? 0 : undefined} className="overflow-x-auto rounded-lg border border-border bg-card focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
                {rows.length === 0 ? (
                    <p className="p-4 text-sm text-muted-foreground">{search.trim() || type || status || difficulty ? "No challenge matches these filters." : "No challenges."}</p>
                ) : (
                    <table className="w-full text-sm">
                        <thead>
                            <tr className="text-left text-xs text-muted-foreground">
                                <th scope="col" className="px-4 py-2 font-normal">Challenge</th>
                                <th scope="col" className="px-4 py-2 font-normal @max-2xl:hidden">Status</th>
                                <th scope="col" className="px-4 py-2 font-normal @max-2xl:hidden">Published</th>
                                <th scope="col" className="px-4 py-2 text-right font-normal">Points</th>
                                {kpis && <th scope="col" className="px-4 py-2 text-right font-normal">Pass rate</th>}
                                {kpis && <th scope="col" className="px-4 py-2 text-right font-normal @max-2xl:hidden">Attempts to pass</th>}
                                {(can("challenge.update") || can("submission.read")) && <th scope="col" className="w-0 px-4 py-2"><span className="sr-only">Actions</span></th>}
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-border">
                            {rows.map((challenge) => (
                                <tr key={challenge.id}>
                                    <td className="max-w-0 px-4 py-2.5">
                                        <span className="block truncate">{challenge.title}</span>
                                        <span className="block truncate text-xs text-muted-foreground"><span className="@2xl:hidden">{STATUSES.find((s) => s.value === challenge.status)?.label} · {challenge.is_published ? "published" : "hidden"} · </span>{showCourse ? `${challenge.course_title} · ` : ""}{challenge.type} · {challenge.difficulty}{challenge.lesson_title ? ` · ${challenge.lesson_title}` : ""}</span>
                                    </td>
                                    <td className="px-4 py-2.5 @max-2xl:hidden"><StatusDot status={STATUS_DOT[challenge.status]} label={STATUSES.find((s) => s.value === challenge.status)?.label} /></td>
                                    <td className="px-4 py-2.5 @max-2xl:hidden">{challenge.is_published ? <Badge variant="success">Published</Badge> : <Badge variant="muted">Hidden</Badge>}</td>
                                    <td className="px-4 py-2.5 text-right tabular-nums">{formatNumber(challenge.points)}</td>
                                    {kpis && <td className="px-4 py-2.5 text-right tabular-nums">{percent(kpis.get(challenge.id)?.passRate)}</td>}
                                    {kpis && <td className="px-4 py-2.5 text-right tabular-nums @max-2xl:hidden">{kpis.get(challenge.id)?.avgAttemptsToPass ?? "-"}</td>}
                                    {(can("challenge.update") || can("submission.read")) && (
                                        <td className="whitespace-nowrap px-4 py-2.5 text-right">
                                            {can("submission.read") && <RowAction icon={LuListChecks} label="Test cases (audited)" target={challenge.title} onClick={() => setViewing(challenge)} />}
                                            {can("challenge.update") && <RowAction icon={LuPencil} label="Edit" target={challenge.title} tone="primary" onClick={() => open(challenge)} />}
                                        </td>
                                    )}
                                </tr>
                            ))}
                        </tbody>
                    </table>
                )}
            </div>
            {query.hasNextPage && !query.isPlaceholderData && (
                <Button variant="outline" size="sm" className="mt-3" disabled={query.isFetchingNextPage} onClick={() => query.fetchNextPage()}>
                    {query.isFetchingNextPage ? "Loading..." : "Load more"}
                </Button>
            )}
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
                            <input
                                id="challenge-points"
                                inputMode="numeric"
                                value={draft.points}
                                onChange={(event) => setDraft({ ...draft, points: event.target.value })}
                                className="h-9 w-full rounded-md border border-input bg-background px-3 text-right text-sm tabular-nums focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                            />
                        </Field>
                    </div>
                )}
            </ConfirmDialog>
        </>
    );
}

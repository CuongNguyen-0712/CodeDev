'use client';

import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";

import { formatDateTime } from "@/components/admin/ui/format";
import Finding from "@/components/admin/ui/finding";
import Panel from "@/components/admin/ui/panel";
import ChallengeManager from "@/components/admin/challenges/challengeManager";
import { useUrlFilters } from "@/components/admin/ui/useUrlFilters";
import { TableSkeleton } from "@/components/admin/ui/adminSkeleton";

import { adminQueries } from "@/queries/premium.query";

import { ErrorReload } from "@/components/ui/error";
import { Badge } from "@/components/shadcn/badge";
import { Button } from "@/components/shadcn/button";
import { Label } from "@/components/shadcn/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/shadcn/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/shadcn/table";

const ALL = "all";
const TYPES = [["quiz", "Quiz"], ["mini_coding", "Solve"], ["fix_bug", "Fix bug"]];
const DIFFICULTIES = [["easy", "Easy"], ["medium", "Medium"], ["hard", "Hard"]];
const STATUSES = [["open", "Open"], ["coming_soon", "Coming soon"], ["closed", "Closed"]];
const percent = (value) => (value === null || value === undefined ? "-" : `${Math.round(value * 100)}%`);
const number = (value) => (value === null || value === undefined ? "-" : String(value));

function Loading() {
    return <TableSkeleton rows={4} columns={5} label="Loading course figures" />;
}

function EmptyRow({ colSpan, children }) {
    return <TableRow><TableCell colSpan={colSpan} className="text-center text-muted-foreground">{children}</TableCell></TableRow>;
}

function TierSummary({ tiers }) {
    return (
        <Table variant="admin">
            <TableHeader>
                <TableRow>
                    <TableHead>Tier</TableHead>
                    <TableHead className="text-right @max-2xl:hidden">Published</TableHead>
                    <TableHead className="text-right">Enrolled</TableHead>
                    <TableHead className="text-right @max-2xl:hidden">Completed</TableHead>
                    <TableHead className="text-right">Completion</TableHead>
                </TableRow>
            </TableHeader>
            <TableBody>
                {tiers.map((t) => (
                    <TableRow key={t.tier}>
                        <TableCell>{t.tier}. {t.label}</TableCell>
                        <TableCell className="text-right tabular-nums @max-2xl:hidden">{t.courses}</TableCell>
                        <TableCell className="text-right tabular-nums">{t.enrolled}</TableCell>
                        <TableCell className="text-right tabular-nums @max-2xl:hidden">{t.completed}</TableCell>
                        <TableCell className="text-right tabular-nums">{percent(t.completionRate)}</TableCell>
                    </TableRow>
                ))}
            </TableBody>
        </Table>
    );
}

function HardStatements({ statements, thresholds }) {
    if (statements.length === 0) {
        return (
            <p className="text-sm text-muted-foreground">
                No statement is answered wrong by more than {percent(thresholds.wrongRatio)} of its learners
                (statements need at least {thresholds.minAnswered} learners to count).
            </p>
        );
    }
    return (
        <ul className="space-y-3">
            {statements.map((s) => (
                <li key={s.id} className="space-y-1 rounded-md border p-3">
                    <div className="flex flex-wrap items-center gap-2 text-sm">
                        <Badge variant="warning">{percent(s.wrongRate)} wrong</Badge>
                        <span className="text-muted-foreground">{s.wrong} of {s.answered} learners · correct answer: {s.correctAnswer}</span>
                    </div>
                    <p className="whitespace-pre-wrap text-sm">{s.statement}</p>
                    <p className="text-xs text-muted-foreground">{s.challengeTitle} ({s.challengeId})</p>
                </li>
            ))}
        </ul>
    );
}

function ExpAudit() {
    const [requested, setRequested] = useState(false);
    const { data, isFetching, isError, refetch } = useQuery(adminQueries.expAudit(requested));

    return (
        <Panel
            title="EXP audit"
            description="Ledger reconciliation and the last 24 hours' anomalies. Runs daily (cron); this only reports, it never changes EXP."
        >
            <div className="space-y-3">
            <Button size="sm" variant="outline" disabled={isFetching} onClick={() => (requested ? refetch() : setRequested(true))}>
                {isFetching ? "Running..." : data ? "Run again" : "Run audit"}
            </Button>
            {isError && <ErrorReload refetch={refetch} />}
            {data && (
                <div className="space-y-4 text-sm">
                    <p className="text-xs text-muted-foreground">Generated {formatDateTime(data.generatedAt)}</p>

                    <div className="space-y-1">
                        <h3 className="font-medium">Cached EXP / level vs ledger: {data.reconciliation.total} user(s)</h3>
                        {data.reconciliation.users.length > 0 && (
                            <Table variant="admin">
                                <TableHeader>
                                    <TableRow>
                                        <TableHead>User</TableHead>
                                        <TableHead className="text-right">Cached EXP</TableHead>
                                        <TableHead className="text-right">Ledger EXP</TableHead>
                                        <TableHead className="text-right">Cached level</TableHead>
                                        <TableHead className="text-right">Ledger level</TableHead>
                                    </TableRow>
                                </TableHeader>
                                <TableBody>
                                    {data.reconciliation.users.map((u) => (
                                        <TableRow key={u.userId}>
                                            <TableCell>{u.username}</TableCell>
                                            <TableCell className="text-right tabular-nums">{u.cachedExp}</TableCell>
                                            <TableCell className="text-right tabular-nums">{u.ledgerExp}</TableCell>
                                            <TableCell className="text-right tabular-nums">{u.cachedLevel}</TableCell>
                                            <TableCell className="text-right tabular-nums">{u.ledgerLevel}</TableCell>
                                        </TableRow>
                                    ))}
                                </TableBody>
                            </Table>
                        )}
                    </div>

                    <div className="space-y-1">
                        <h3 className="font-medium">EXP gained in 24 h above the daily p99</h3>
                        <p className="text-muted-foreground">
                            p99 = {number(data.anomalies.dailyExp.p99)} EXP over {data.anomalies.dailyExp.samples} user-days
                            (last {data.anomalies.dailyExp.baselineDays} days).
                        </p>
                        {data.anomalies.dailyExp.users.length === 0
                            ? <p className="text-muted-foreground">Nobody above it.</p>
                            : (
                                <ul className="list-disc pl-5">
                                    {data.anomalies.dailyExp.users.map((u) => (
                                        <li key={u.userId}>{u.username}: {u.gained} EXP in {u.transactions} reward(s)</li>
                                    ))}
                                </ul>
                            )}
                    </div>

                    <div className="space-y-1">
                        <h3 className="font-medium">Same passing code from several accounts</h3>
                        {data.anomalies.sharedSolutions.length === 0
                            ? <p className="text-muted-foreground">None in the last 24 hours.</p>
                            : (
                                <ul className="list-disc pl-5">
                                    {data.anomalies.sharedSolutions.map((s) => (
                                        <li key={`${s.challengeId}-${s.codeHash}`}>
                                            {s.challengeTitle} ({s.courseId}): {s.accounts} accounts, {s.usernames.join(", ")}
                                        </li>
                                    ))}
                                </ul>
                            )}
                    </div>

                    <div className="space-y-1">
                        <h3 className="font-medium">Quiz answered unusually fast</h3>
                        <p className="text-muted-foreground">{data.anomalies.fastQuizAnswers.note}</p>
                    </div>
                </div>
            )}
            </div>
        </Panel>
    );
}

/** The course's finding: the tried challenge with the lowest pass rate. */
function HardestChallenge({ challenges }) {
    const hardest = challenges.filter((c) => c.tried > 0 && c.passRate != null).sort((a, b) => a.passRate - b.passRate)[0];
    if (!hardest) return <Panel label="Hardest challenge"><p className="text-sm text-muted-foreground">No learner has tried a challenge of this course yet.</p></Panel>;
    return (
        <Panel label="Hardest challenge">
            <p className="text-sm">
                <Finding tone={hardest.passRate < 0.5 ? "attention" : "good"}>
                    Hardest challenge: <span className="font-medium">{hardest.title}</span>, {percent(hardest.passRate)} of {hardest.tried} learners passed
                    {hardest.avgAttemptsToPass != null && <>, after {number(hardest.avgAttemptsToPass)} attempts on average</>}.
                </Finding>
            </p>
        </Panel>
    );
}

/** Content KPIs of one course (V1.3 §11.3, §11.6) and the EXP audit report. Read-only. */
export default function ContentKpiAdmin() {
    const courses = useQuery(adminQueries.courses());
    const [filters, setFilters] = useUrlFilters({ course: 80, type: TYPES.map(([value]) => value), status: STATUSES.map(([value]) => value), difficulty: DIFFICULTIES.map(([value]) => value), q: 100 });
    const list = courses.data?.courses || [];
    const courseId = list.some((course) => course.id === filters.course) ? filters.course : null;
    const kpis = useQuery(adminQueries.contentKpis(courseId));
    // Pass rate and attempts come from the per-course KPI query, so they fill in only when one course is picked.
    const kpiById = useMemo(() => (kpis.data ? new Map(kpis.data.challenges.map((c) => [c.id, c])) : null), [kpis.data]);

    if (courses.isPending) return <Loading />;
    if (courses.isError) return <ErrorReload refetch={courses.refetch} />;

    const data = kpis.data;

    return (
        <div className="space-y-4">
            <div className="flex flex-wrap gap-4">
                <div className="w-full max-w-md space-y-1.5">
                    <Label htmlFor="kpi-course">Course</Label>
                    <Select value={courseId || ALL} onValueChange={(value) => setFilters({ course: value === ALL ? "" : value })}>
                        <SelectTrigger id="kpi-course" className="w-full"><SelectValue /></SelectTrigger>
                        <SelectContent>
                            <SelectItem value={ALL}>All courses</SelectItem>
                            {list.map((course) => (
                                <SelectItem key={course.id} value={course.id}>{course.title}</SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                </div>
                <div className="w-40 space-y-1.5">
                    <Label htmlFor="kpi-type">Type</Label>
                    <Select value={filters.type || ALL} onValueChange={(value) => setFilters({ type: value === ALL ? "" : value })}>
                        <SelectTrigger id="kpi-type" className="w-full"><SelectValue /></SelectTrigger>
                        <SelectContent>
                            <SelectItem value={ALL}>All types</SelectItem>
                            {TYPES.map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}
                        </SelectContent>
                    </Select>
                </div>
                <div className="w-40 space-y-1.5">
                    <Label htmlFor="kpi-difficulty">Difficulty</Label>
                    <Select value={filters.difficulty || ALL} onValueChange={(value) => setFilters({ difficulty: value === ALL ? "" : value })}>
                        <SelectTrigger id="kpi-difficulty" className="w-full"><SelectValue /></SelectTrigger>
                        <SelectContent>
                            <SelectItem value={ALL}>All difficulties</SelectItem>
                            {DIFFICULTIES.map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}
                        </SelectContent>
                    </Select>
                </div>
                <div className="w-40 space-y-1.5">
                    <Label htmlFor="kpi-status">Status</Label>
                    <Select value={filters.status || ALL} onValueChange={(value) => setFilters({ status: value === ALL ? "" : value })}>
                        <SelectTrigger id="kpi-status" className="w-full"><SelectValue /></SelectTrigger>
                        <SelectContent>
                            <SelectItem value={ALL}>All statuses</SelectItem>
                            {STATUSES.map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}
                        </SelectContent>
                    </Select>
                </div>
            </div>

            {data && <HardestChallenge challenges={data.challenges} />}

            {/* ChallengeManager draws its own panel, so only the heading and its explanation sit above it. */}
            <div className="space-y-3">
                <div className="space-y-0.5">
                    <h2 className="text-base font-semibold">Challenges</h2>
                    <p className="text-sm text-muted-foreground">{courseId
                        ? "Every challenge of the course, published or not. Attempts to pass counts the passing attempt (1 = passed first try); KPIs cover published quiz and coding challenges."
                        : "Every challenge of every course. Pick a course to see pass rate and attempts to pass."}</p>
                </div>
                <ChallengeManager courseId={courseId} type={filters.type} status={filters.status} difficulty={filters.difficulty} q={filters.q} onSearch={(q) => setFilters({ q })} kpis={kpiById} />
            </div>

            {kpis.isPending && courseId && <Loading />}
            {kpis.isError && <ErrorReload refetch={kpis.refetch} />}
            {data && (
                <>
                    <Panel title="Completion by tier" description="Every course that is not deleted; unenrolled learners excluded.">
                        <div className="space-y-3">
                            <TierSummary tiers={data.tiers} />
                            <p className="text-sm">
                                This course ({data.course.level || "no level"}): {data.completion.completed} of {data.completion.enrolled} enrolled
                                learners completed ({percent(data.completion.completionRate)}).
                            </p>
                        </div>
                    </Panel>

                    <Panel title="True/False statements most learners get wrong" description="First answer of each learner only.">
                        <HardStatements statements={data.hardStatements} thresholds={data.thresholds} />
                    </Panel>
                </>
            )}

            <ExpAudit />
        </div>
    );
}

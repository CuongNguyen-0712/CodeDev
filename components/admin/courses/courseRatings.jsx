'use client';

import { useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";

import { adminClient } from "@/clients/premium.client";
import { adminKeys } from "@/keys/admin.keys";
import { useApp } from "@/contexts/appContext";
import { QUERY_TIMES, retryTransient } from "@/lib/queryTimes";
import { LOW_RATING, MILESTONE_LABEL, MIN_RATINGS } from "@/lib/ratingRules";
import { useAdmin } from "@/components/admin/adminContext";
import { ConfirmDialog } from "@/components/admin/confirmDialog";
import { useAdminSetRatingHidden } from "@/mutations/premium.mutation";
import BarChart from "@/components/admin/ui/barChart";
import HBar from "@/components/admin/ui/hBar";
import Finding from "@/components/admin/ui/finding";
import Panel from "@/components/admin/ui/panel";
import RowAction from "@/components/admin/ui/rowAction";
import { TableSkeleton } from "@/components/admin/ui/adminSkeleton";
import { formatNumber, formatRelative } from "@/components/admin/ui/format";
import { Badge } from "@/components/shadcn/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/shadcn/table";

import { LuEye, LuEyeOff, LuStar } from "react-icons/lu";

const starsLabel = (stars) => (stars === 1 ? "1 star" : `${stars} stars`);
const weekLabel = (iso) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

/** One-line reading of the ratings, in the words the Overview findings use. */
function ratingFinding(data) {
    if (!data.count) return data.hidden ? `No visible rating · ${formatNumber(data.hidden)} hidden.` : "No learner has rated this course yet.";
    const average = Number(data.average).toFixed(2);
    const recent = data.recent.count ? ` · last 30 days ${Number(data.recent.average).toFixed(2)} from ${formatNumber(data.recent.count)}` : "";
    const hidden = data.hidden ? ` · ${formatNumber(data.hidden)} hidden` : "";
    const text = `${average} out of 5 from ${formatNumber(data.count)} rating${data.count === 1 ? "" : "s"}${recent}${hidden}.`;
    // Shown to learners from MIN_RATINGS on; a low average with enough ratings needs a look.
    if (data.count >= LOW_RATING.minRatings && data.average < LOW_RATING.below) return <Finding tone="attention">{text}</Finding>;
    return data.count < MIN_RATINGS ? `${text} Learners see it from ${MIN_RATINGS} ratings.` : text;
}

/** Learners' ratings of one course: average, 1-5 distribution, and hiding a rating (docs/admin-panel-plan.md 12.5). */
export default function CourseRatings({ courseId }) {
    const { can } = useAdmin();
    const { showAlert } = useApp();
    const [target, setTarget] = useState(null);
    const setHidden = useAdminSetRatingHidden();
    const query = useQuery({
        queryKey: adminKeys.ratings(courseId),
        queryFn: () => adminClient.getCourseRatings(courseId),
        enabled: Boolean(courseId),
        ...QUERY_TIMES.live,
        retry: retryTransient,
    });

    if (query.isPending) return <TableSkeleton rows={5} columns={4} label="Loading ratings" />;
    if (query.isError) return <p className="text-sm">Couldn&apos;t load the ratings. <button type="button" className="font-medium text-primary-ink hover:underline" onClick={() => query.refetch()}>Retry</button></p>;

    const data = query.data;
    return (
        <div className="space-y-4">
            <Panel title="Ratings" description={ratingFinding(data)}>
                <div className="grid gap-6 @3xl:grid-cols-2">
                    <div className="min-w-0">
                        <h3 className="mb-3 text-sm font-medium">Visible ratings by stars</h3>
                        <HBar
                            rows={[...data.histogram].reverse().map((row) => ({
                                key: row.stars,
                                label: starsLabel(row.stars),
                                value: row.count,
                                detail: data.count ? `${Math.round((row.count / data.count) * 100)}%` : null,
                            }))}
                            label="Visible ratings by number of stars"
                        />
                    </div>
                    <div className="min-w-0">
                        <h3 className="mb-1 text-sm font-medium">Ratings given or changed per week, last 12 weeks</h3>
                        <BarChart
                            data={(data.weekly || []).map((row) => ({ label: row.week, value: row.count }))}
                            label="Visible ratings given or changed per week, last 12 weeks"
                            height={150}
                            unit="weeks"
                            formatLabel={weekLabel}
                        />
                    </div>
                </div>
            </Panel>

            <Panel label="Individual ratings" bare>
                {data.items.length === 0 ? (
                    <p className="p-4 text-sm text-muted-foreground">No ratings yet. Learners are asked at 20% and 50% of the course and when they finish it.</p>
                ) : (
                    <Table variant="admin">
                        <TableHeader>
                            <TableRow>
                                <TableHead className="px-4">Learner</TableHead>
                                <TableHead className="px-4">Stars</TableHead>
                                <TableHead className="px-4 @max-2xl:hidden">Updated</TableHead>
                                <TableHead className="w-0 px-4"><span className="sr-only">Actions</span></TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {data.items.map((item) => (
                                <TableRow key={item.user_id}>
                                    <TableCell className="max-w-0 px-4 py-2.5">
                                        {can("user.read")
                                            ? <Link href={`/admin/users/${encodeURIComponent(item.user_id)}`} className="block truncate hover:underline">{item.username}</Link>
                                            : <span className="block truncate">{item.username}</span>}
                                        {item.hidden && <span className="text-sm text-muted-foreground">Hidden: not in the average</span>}
                                    </TableCell>
                                    <TableCell className="px-4 py-2.5">
                                        {/* Each milestone the learner rated, the latest (the one in the average) last. */}
                                        <span className="flex flex-wrap items-center gap-x-3 gap-y-1 tabular-nums">
                                            {(item.milestones || [{ milestone: null, stars: item.stars }]).map((m) => (
                                                <span key={m.milestone ?? "stars"} className="flex items-center gap-1">
                                                    {m.milestone && <span className="text-sm text-muted-foreground">{MILESTONE_LABEL[m.milestone]}</span>}
                                                    <LuStar className="size-3.5 text-xp fill-xp/20" aria-hidden="true" />
                                                    {m.stars} of 5
                                                </span>
                                            ))}
                                            {item.hidden && <Badge variant="muted">Hidden</Badge>}
                                        </span>
                                    </TableCell>
                                    <TableCell className="px-4 py-2.5 text-muted-foreground @max-2xl:hidden">{formatRelative(item.updated_at)}</TableCell>
                                    <TableCell className="px-4 py-2.5 text-right">
                                        <RowAction
                                            icon={item.hidden ? LuEye : LuEyeOff}
                                            label={item.hidden ? "Show" : "Hide"}
                                            target={`the rating of ${item.username}`}
                                            tone={item.hidden ? "primary" : "danger"}
                                            onClick={() => setTarget(item)}
                                        />
                                    </TableCell>
                                </TableRow>
                            ))}
                        </TableBody>
                    </Table>
                )}
            </Panel>

            <ConfirmDialog
                open={Boolean(target)}
                onOpenChange={(value) => !value && setTarget(null)}
                title={target ? `${target.hidden ? "Show" : "Hide"} the rating of ${target.username}` : ""}
                description={target?.hidden
                    ? "Their ratings count in the course average again."
                    : "All of this learner's milestone ratings leave the course average. They still see their own stars and can change them."}
                confirmLabel={target?.hidden ? "Show rating" : "Hide rating"}
                destructive={!target?.hidden}
                reasonLabel="Reason"
                onConfirm={(reason) => setHidden.mutate(
                    { courseId, userId: target.user_id, hidden: !target.hidden, reason },
                    {
                        onSuccess: () => { showAlert(200, target.hidden ? "Rating shown" : "Rating hidden"); query.refetch(); },
                        onError: (error) => showAlert(error?.status || 500, error?.message || "The rating was not changed"),
                    }
                )}
            />
        </div>
    );
}

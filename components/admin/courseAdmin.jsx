'use client';

import Link from "next/link";
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";

import { adminQueries } from "@/queries/premium.query";

import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/shadcn/select";
import ListErrorLine from "@/components/admin/ui/listErrorLine";
import ListSkeleton, { EmptyLine } from "@/components/admin/ui/listSkeleton";
import ListSearch, { matches } from "@/components/admin/ui/listSearch";
import StatusDot from "@/components/admin/ui/statusDot";
import LoadMore, { useClientPage } from "@/components/admin/ui/loadMore";
import Panel from "@/components/admin/ui/panel";
import Toolbar from "@/components/admin/ui/toolbar";
import { formatMoney, formatNumber } from "@/components/admin/ui/format";
import { useUrlFilters } from "@/components/admin/ui/useUrlFilters";

const STATUSES = ["published", "draft", "unpublished", "archived"];
const ACCESS_MODELS = ["free", "premium"];

const priceLabel = (offer) => (offer.priceType === "money" ? formatMoney(offer.amount, offer.currency) : `${formatNumber(offer.amount)} pts`);

function CourseRow({ course }) {
    const offers = course.offers || [];
    return (
        <li>
            <Link
                href={`/admin/courses/${encodeURIComponent(course.id)}`}
                className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 px-4 py-3 hover:bg-muted/60 focus-visible:bg-muted/60 focus-visible:outline-none @xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_auto]"
            >
                <span className="min-w-0">
                    <span className="block truncate font-medium">{course.title}</span>
                    <span className="flex min-w-0 flex-wrap items-center gap-x-2 text-sm text-muted-foreground">
                        <StatusDot status={course.publishStatus} />
                        <span className="capitalize">{course.accessModel}</span>
                        {course.level && <span className="capitalize">{course.level}</span>}
                        <span>{formatNumber(course.students)} {course.students === 1 ? "learner" : "learners"}</span>
                    </span>
                </span>
                <span className="hidden @xl:block" />
                <span className="text-right text-sm tabular-nums text-muted-foreground">
                    {offers.length ? offers.map((offer) => <span key={offer.priceType} className="block">{priceLabel(offer)}</span>) : "-"}
                </span>
            </Link>
        </li>
    );
}

export default function CourseAdmin() {
    const { data, isPending, isError, refetch } = useQuery(adminQueries.courses());
    const [{ q, status, access }, update] = useUrlFilters({ q: 100, status: STATUSES, access: ACCESS_MODELS });

    const courses = data?.courses;
    // Memoised: useClientPage starts over when the filtered list changes identity.
    const shown = useMemo(() => (courses || []).filter((course) => (!status || course.publishStatus === status) && (!access || course.accessModel === access)
        && matches(q, course.title, course.id, course.publishStatus, course.accessModel)), [courses, status, access, q]);
    const page = useClientPage(shown);

    return (
        <>
            {courses?.length > 0 && (
                <Toolbar search={<ListSearch className="" value={q} onChange={(value) => update({ q: value })} label="Search courses by title, slug or status" shown={shown.length} total={courses.length} noun="courses" delay={300}>
                    <Select value={status || "any"} onValueChange={(value) => update({ status: value === "any" ? "" : value })}>
                        <SelectTrigger className="w-40" aria-label="Filter by status"><SelectValue /></SelectTrigger>
                        <SelectContent>
                            <SelectItem value="any">Any status</SelectItem>
                            {STATUSES.map((value) => <SelectItem key={value} value={value} className="capitalize">{value}</SelectItem>)}
                        </SelectContent>
                    </Select>
                    <Select value={access || "any"} onValueChange={(value) => update({ access: value === "any" ? "" : value })}>
                        <SelectTrigger className="w-40" aria-label="Filter by access model"><SelectValue /></SelectTrigger>
                        <SelectContent>
                            <SelectItem value="any">Any access</SelectItem>
                            {ACCESS_MODELS.map((value) => <SelectItem key={value} value={value} className="capitalize">{value}</SelectItem>)}
                        </SelectContent>
                    </Select>
                </ListSearch>} />
            )}

            <Panel bare label="Courses" busy={isPending} className="overflow-hidden">
                {isPending ? (
                    <ul className="divide-y divide-border"><ListSkeleton /></ul>
                ) : isError ? (
                    <ListErrorLine noun="courses" onRetry={() => refetch()} />
                ) : shown.length === 0 ? (
                    <EmptyLine>{!courses?.length ? "No courses yet." : q.trim() ? `No course matches “${q.trim()}”.` : "No course matches these filters."}</EmptyLine>
                ) : (
                    <ul className="divide-y divide-border">
                        {page.visible.map((course) => <CourseRow key={course.id} course={course} />)}
                    </ul>
                )}
            </Panel>
            {shown.length > 0 && <LoadMore shown={page.shown} total={page.total} hasMore={page.hasMore} onMore={page.more} />}
        </>
    );
}

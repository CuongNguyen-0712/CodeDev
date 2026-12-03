'use client';

import Link from "next/link";
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";

import { adminQueries } from "@/queries/premium.query";

import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/shadcn/select";
import ListErrorLine from "@/components/admin/ui/listErrorLine";
import { EmptyLine } from "@/components/admin/ui/listSkeleton";
import { TableSkeleton } from "@/components/admin/ui/adminSkeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/shadcn/table";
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
    const href = `/admin/courses/${encodeURIComponent(course.id)}`;
    return (
        <TableRow>
            <TableCell className="w-full max-w-0 px-4">
                <Link href={href} className="block truncate rounded-sm font-medium hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">{course.title}</Link>
                <span className="block truncate text-xs text-muted-foreground @2xl:hidden">
                    <span className="capitalize">{course.accessModel}</span>{course.level && <> · <span className="capitalize">{course.level}</span></>} · {formatNumber(course.students)} {course.students === 1 ? "learner" : "learners"}
                </span>
            </TableCell>
            <TableCell className="px-4"><StatusDot status={course.publishStatus} /></TableCell>
            <TableCell className="px-4 capitalize text-muted-foreground @max-2xl:hidden">{course.accessModel}</TableCell>
            <TableCell className="px-4 capitalize text-muted-foreground @max-3xl:hidden">{course.level || "-"}</TableCell>
            <TableCell className="px-4 text-right tabular-nums @max-2xl:hidden">{formatNumber(course.students)}</TableCell>
            <TableCell className="px-4 text-right tabular-nums text-muted-foreground">
                {offers.length ? offers.map((offer) => <span key={offer.priceType} className="block">{priceLabel(offer)}</span>) : "-"}
            </TableCell>
        </TableRow>
    );
}

export default function CourseAdmin() {
    const { data, isPending, isError, refetch } = useQuery(adminQueries.courses());
    const [{ q, status, access }, update] = useUrlFilters({ q: 100, status: STATUSES, access: ACCESS_MODELS });

    const courses = data?.courses;
    const shown = useMemo(() => (courses || []).filter((course) => (!status || course.publishStatus === status) && (!access || course.accessModel === access)
        && matches(q, course.title, course.id, course.publishStatus, course.accessModel)), [courses, status, access, q]);
    const page = useClientPage(shown, 50, [q, status, access].join("|"));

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
                    <TableSkeleton bare rows={8} columns={5} label="Loading courses" />
                ) : isError ? (
                    <ListErrorLine noun="courses" onRetry={() => refetch()} />
                ) : shown.length === 0 ? (
                    <EmptyLine>{!courses?.length ? "No courses yet." : q.trim() ? `No course matches “${q.trim()}”.` : "No course matches these filters."}</EmptyLine>
                ) : (
                    <Table variant="admin" stickyHead>
                        <TableHeader>
                            <TableRow>
                                <TableHead scope="col" className="px-4">Course</TableHead>
                                <TableHead scope="col" className="px-4">Status</TableHead>
                                <TableHead scope="col" className="px-4 @max-2xl:hidden">Access</TableHead>
                                <TableHead scope="col" className="px-4 @max-3xl:hidden">Level</TableHead>
                                <TableHead scope="col" className="px-4 text-right @max-2xl:hidden">Learners</TableHead>
                                <TableHead scope="col" className="px-4 text-right">Price</TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {page.visible.map((course) => <CourseRow key={course.id} course={course} />)}
                        </TableBody>
                    </Table>
                )}
            </Panel>
            {shown.length > 0 && <LoadMore shown={page.shown} total={page.total} hasMore={page.hasMore} onMore={page.more} />}
        </>
    );
}

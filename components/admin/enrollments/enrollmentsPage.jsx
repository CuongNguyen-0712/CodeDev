'use client';

import Link from "next/link";
import { useEffect, useState } from "react";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";

import { adminClient } from "@/clients/premium.client";
import { useApp } from "@/contexts/appContext";
import { useAdmin } from "@/components/admin/adminContext";
import { ConfirmDialog } from "@/components/admin/confirmDialog";
import LoadMore from "@/components/admin/ui/loadMore";
import Panel from "@/components/admin/ui/panel";
import Toolbar from "@/components/admin/ui/toolbar";
import RowAction from "@/components/admin/ui/rowAction";
import StatusDot from "@/components/admin/ui/statusDot";
import { useUrlFilters } from "@/components/admin/ui/useUrlFilters";
import { DateField, toLocalValue } from "@/components/admin/ui/dateField";
import { formatDate, formatRelative } from "@/components/admin/ui/format";
import { Badge } from "@/components/shadcn/badge";
import { Button } from "@/components/shadcn/button";
import { Field, FieldLabel } from "@/components/shadcn/field";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/shadcn/select";
import ListSearch, { trim } from "@/components/admin/ui/listSearch";
import ListErrorLine from "@/components/admin/ui/listErrorLine";
import { EmptyLine } from "@/components/admin/ui/listSkeleton";
import { TableSkeleton } from "@/components/admin/ui/adminSkeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/shadcn/table";
import { adminKeys } from "@/keys/admin.keys";
import { QUERY_TIMES, retryTransient } from "@/lib/queryTimes";
import { useAdminGrant, useAdminRevoke } from "@/mutations/premium.mutation";
import { adminQueries } from "@/queries/premium.query";

import { LuBan, LuX } from "react-icons/lu";

/** Typing finds users through /api/admin/search (user.read); picking one sets ?user=<publicId>. */
function UserFilter({ userId, username, onPick }) {
    const [term, setTerm] = useState("");
    const found = useQuery(adminQueries.search(term, "user"));
    const items = found.data?.groups?.[0]?.items || [];

    if (userId) {
        return (
            <span className="inline-flex h-9 items-center gap-2 rounded-md border border-border bg-card pl-3 text-sm">
                <span className="font-medium">{username || userId}</span>
                <Button variant="ghost" size="icon" className="size-8" aria-label="Clear user filter" onClick={() => onPick("")}><LuX aria-hidden="true" /></Button>
            </span>
        );
    }
    return (
        <div className="relative">
            <ListSearch value={term} normalize={trim} onChange={setTerm} label="Find a user" placeholder="Find a user" delay={250} className="" />
            {term.length >= 2 && (
                <ul className="absolute left-0 top-full z-20 mt-1 max-h-72 w-full min-w-64 list-none divide-y divide-border overflow-y-auto rounded-md border border-border bg-popover shadow-md" aria-label="Matching users">
                    {found.isError ? <li className="px-3 py-2 text-sm">Search failed.</li> : items.length === 0 ? (
                        <li className="px-3 py-2 text-sm text-muted-foreground">{found.isFetching ? "Searching…" : `No user matches “${term}”.`}</li>
                    ) : items.map((item) => (
                        <li key={item.id}>
                            <button type="button" onClick={() => { setTerm(""); onPick(item.id, item.label); }} className="block w-full px-3 py-2 text-left hover:bg-muted focus-visible:bg-muted focus-visible:outline-none">
                                <span className="block truncate text-sm font-medium">{item.label}</span>
                                <span className="block truncate text-xs text-muted-foreground">{item.detail}</span>
                            </button>
                        </li>
                    ))}
                </ul>
            )}
        </div>
    );
}

function EnrollmentRow({ item, canGrant, onRevoke }) {
    const { user, course, register, entitlement } = item;
    return (
        <TableRow>
            <TableCell className="w-1/3 max-w-0 px-4">
                <Link href={`/admin/users/${encodeURIComponent(user.publicId)}`} className="block truncate rounded-sm font-medium hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">{user.username}</Link>
                <span className="block truncate text-xs text-muted-foreground">{user.email}</span>
            </TableCell>
            <TableCell className="max-w-0 px-4 @max-2xl:w-full @2xl:w-1/3"><span className="block truncate" title={course.title}>{course.title}</span></TableCell>
            <TableCell className="px-4">
                {register
                    ? <span className="flex items-center gap-2"><StatusDot status={register.status === "completed" ? "completed" : "running"} label={(register.status || "enrolled").replace("_", " ")} /><span className="tabular-nums text-muted-foreground">{register.progress}%</span></span>
                    : <span className="text-muted-foreground">Never opened</span>}
            </TableCell>
            <TableCell className="px-4 text-muted-foreground @max-3xl:hidden">{register?.last_seen ? formatRelative(register.last_seen) : "-"}</TableCell>
            <TableCell className="px-4">
                {entitlement
                    ? <span className="flex items-center gap-2"><Badge variant={entitlement.status === "active" ? "success" : "muted"}>{entitlement.status}</Badge><span className="text-muted-foreground @max-2xl:hidden">{entitlement.source.replace("_", " ")}</span></span>
                    : <span className="text-muted-foreground">None</span>}
            </TableCell>
            <TableCell className="px-4 text-muted-foreground @max-3xl:hidden">{entitlement ? (entitlement.expires_at ? formatDate(entitlement.expires_at) : "No end date") : "-"}</TableCell>
            {canGrant && (
                <TableCell className="px-2 text-right">
                    {entitlement?.status === "active" && <RowAction icon={LuBan} label="Revoke" target={`${user.username} from ${course.title}`} tone="danger" onClick={() => onRevoke(item)} />}
                </TableCell>
            )}
        </TableRow>
    );
}

/** Grant any course to the filtered user; the server checks rank, recent sign-in and the reason. */
function GrantForm({ user, courses }) {
    const { showAlert } = useApp();
    const grant = useAdminGrant();
    const [courseId, setCourseId] = useState("");
    const [expiresAt, setExpiresAt] = useState("");
    const [confirming, setConfirming] = useState(false);
    const course = courses.find((c) => c.id === courseId);
    return (
        <form onSubmit={(event) => { event.preventDefault(); if (courseId) setConfirming(true); }} className="mb-4 grid grid-cols-1 items-end gap-3 rounded-lg border border-border p-4 @xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
            <Field>
                <FieldLabel htmlFor="grant-course">Grant access to</FieldLabel>
                <Select value={courseId || undefined} onValueChange={setCourseId}>
                    <SelectTrigger id="grant-course" className="w-full"><SelectValue placeholder="Choose a course" /></SelectTrigger>
                    <SelectContent>
                        {courses.filter((c) => c.publishStatus !== "archived").map((c) => <SelectItem key={c.id} value={c.id}>{c.title}</SelectItem>)}
                    </SelectContent>
                </Select>
            </Field>
            <Field>
                <FieldLabel htmlFor="grant-expiry">Expires on (optional)</FieldLabel>
                <DateField id="grant-expiry" value={expiresAt} onChange={setExpiresAt} min={toLocalValue(new Date(), false)} clearable placeholder="No end date" presets={[{ label: "30 days", days: 30 }, { label: "90 days", days: 90 }, { label: "1 year", days: 365 }]} />
            </Field>
            <Button type="submit" disabled={!courseId || grant.isPending}>{grant.isPending ? "Granting..." : "Grant access"}</Button>
            <ConfirmDialog
                open={confirming}
                onOpenChange={setConfirming}
                title="Grant course access?"
                description={`${user.username} gets "${course?.title}"${expiresAt ? ` until ${expiresAt}` : " with no end date"}.`}
                confirmLabel="Grant access"
                destructive={false}
                reasonLabel="Reason"
                onConfirm={(reason) => grant.mutate(
                    { userId: user.publicId, courseId, reason, ...(expiresAt ? { expiresAt: new Date(`${expiresAt}T23:59:59`).toISOString() } : {}) },
                    {
                        onSuccess: () => { showAlert(200, "Access granted"); setExpiresAt(""); },
                        onError: (error) => showAlert(error?.status || 500, error?.message || "Request failed"),
                    }
                )}
            />
        </form>
    );
}

export default function EnrollmentsPage() {
    const { can } = useAdmin();
    const { showAlert } = useApp();
    const revoke = useAdminRevoke();
    const [{ course, user }, update] = useUrlFilters({ course: 64, user: 64 });
    const [revoking, setRevoking] = useState(null);
    const [pickedName, setPickedName] = useState("");
    const courses = useQuery(adminQueries.courses());
    const courseList = courses.data?.courses || [];
    const canGrant = can("entitlement.grant");

    const filters = { course, user };
    const query = useInfiniteQuery({
        queryKey: adminKeys.enrollments(filters),
        queryFn: ({ pageParam }) => adminClient.listEnrollments({ ...filters, cursor: pageParam }),
        initialPageParam: null,
        getNextPageParam: (page) => page.nextCursor,
        enabled: Boolean(course || user),
        ...QUERY_TIMES.live,
        retry: retryTransient,
    });
    const items = query.data?.pages.flatMap((page) => page.items) || [];
    const username = pickedName || items.find((item) => item.user.publicId === user)?.user.username;

    return (
        <>
            <Toolbar active={[course, user].filter(Boolean).length} filters={<>
                <Select value={course || "any"} onValueChange={(value) => update({ course: value === "any" ? "" : value })}>
                    <SelectTrigger className="w-64" aria-label="Filter by course"><SelectValue /></SelectTrigger>
                    <SelectContent>
                        <SelectItem value="any">Any course</SelectItem>
                        {courseList.map((c) => <SelectItem key={c.id} value={c.id}>{c.title}</SelectItem>)}
                    </SelectContent>
                </Select>
                <UserFilter userId={user} username={username} onPick={(id, name) => { setPickedName(name || ""); update({ user: id }); }} />
            </>} />

            {canGrant && user && <GrantForm user={{ publicId: user, username: username || user }} courses={courseList} />}

            <Panel bare label="Enrollments" busy={query.isPending && query.fetchStatus !== "idle"}>
                {!course && !user ? (
                    <EmptyLine>Pick a course or a user to see who is enrolled or has access.</EmptyLine>
                ) : query.isPending ? (
                    <TableSkeleton bare rows={8} columns={5} label="Loading enrollments" />
                ) : query.isError ? (
                    <ListErrorLine noun="enrollments" onRetry={() => query.refetch()} />
                ) : items.length === 0 ? (
                    <EmptyLine>No enrollment or access for this filter.</EmptyLine>
                ) : (
                    <Table variant="admin">
                        <TableHeader>
                            <TableRow>
                                <TableHead scope="col" className="px-4">User</TableHead>
                                <TableHead scope="col" className="px-4">Course</TableHead>
                                <TableHead scope="col" className="px-4">Progress</TableHead>
                                <TableHead scope="col" className="px-4 @max-3xl:hidden">Last seen</TableHead>
                                <TableHead scope="col" className="px-4">Access</TableHead>
                                <TableHead scope="col" className="px-4 @max-3xl:hidden">Expires</TableHead>
                                {canGrant && <TableHead scope="col" className="px-2"><span className="sr-only">Actions</span></TableHead>}
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {items.map((item) => <EnrollmentRow key={`${item.user.publicId}:${item.course.id}`} item={item} canGrant={canGrant} onRevoke={setRevoking} />)}
                        </TableBody>
                    </Table>
                )}
            </Panel>

            {items.length > 0 && (
                <LoadMore shown={items.length} hasMore={query.hasNextPage} loading={query.isFetchingNextPage} onMore={() => query.fetchNextPage()} />
            )}

            <ConfirmDialog
                open={Boolean(revoking)}
                onOpenChange={(open) => !open && setRevoking(null)}
                title="Revoke course access?"
                description={`${revoking?.user.username} loses access to "${revoking?.course.title}" immediately.`}
                confirmLabel="Revoke access"
                reasonLabel="Reason for revoking"
                onConfirm={(reason) => revoke.mutate(
                    { entitlementId: revoking.entitlement.id, reason },
                    {
                        onSuccess: () => showAlert(200, "Access revoked"),
                        onError: (error) => showAlert(error?.status || 500, error?.message || "Request failed"),
                    }
                )}
            />
        </>
    );
}

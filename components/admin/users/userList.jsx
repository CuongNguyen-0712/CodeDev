'use client';

import Link from "next/link";
import { useInfiniteQuery } from "@tanstack/react-query";

import { adminClient } from "@/clients/premium.client";
import { adminKeys } from "@/keys/admin.keys";
import { QUERY_TIMES, retryTransient } from "@/lib/queryTimes";
import PageHeader from "@/components/admin/shell/pageHeader";
import Panel from "@/components/admin/ui/panel";
import Toolbar from "@/components/admin/ui/toolbar";
import Finding, { plural } from "@/components/admin/ui/finding";
import StatusDot from "@/components/admin/ui/statusDot";
import TabBar from "@/components/admin/ui/tabBar";
import { useUrlFilters } from "@/components/admin/ui/useUrlFilters";
import ExportLink from "@/components/admin/ui/exportLink";
import DateRange, { urlDay } from "@/components/admin/ui/dateRange";
import { formatDate, formatNumber, formatRelative } from "@/components/admin/ui/format";
import { Badge } from "@/components/shadcn/badge";
import ListSearch, { trim } from "@/components/admin/ui/listSearch";
import ListErrorLine from "@/components/admin/ui/listErrorLine";
import { EmptyLine } from "@/components/admin/ui/listSkeleton";
import { TableSkeleton } from "@/components/admin/ui/adminSkeleton";
import LoadMore from "@/components/admin/ui/loadMore";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/shadcn/table";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/shadcn/select";

const TABS = [
    { key: "all", label: "All" },
    { key: "active", label: "Active" },
    { key: "unverified", label: "Unverified" },
    { key: "suspended", label: "Suspended" },
    { key: "blocked", label: "Blocked" },
];
const SORTS = [
    { key: "newest", label: "Newest first" },
    { key: "oldest", label: "Oldest first" },
    { key: "seen", label: "Last seen" },
];
const ROLES = ["super_admin", "admin", "course_manager", "instructor", "user"];
const roleLabel = (code) => code.replace("_", " ");

function UserRow({ user }) {
    const staff = user.roles.filter((code) => code !== "user" && code !== "student");
    return (
        <TableRow>
            <TableCell className="w-full max-w-0 px-4 @2xl:w-1/3">
                <span className="flex min-w-0 items-center gap-2">
                    <Link href={`/admin/users/${encodeURIComponent(user.id)}`} className="truncate rounded-sm font-medium hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">{user.username}</Link>
                    {staff.map((code) => (
                        <Badge key={code} variant={code.endsWith("admin") ? "primary" : "muted"} className="shrink-0 capitalize">{roleLabel(code)}</Badge>
                    ))}
                </span>
                <span className="block truncate text-xs text-muted-foreground @2xl:hidden">{user.email}{user.last_active_at ? ` · seen ${formatRelative(user.last_active_at)}` : ""}</span>
            </TableCell>
            <TableCell className="w-1/3 max-w-0 px-4 text-muted-foreground @max-2xl:hidden"><span className="block truncate">{user.email}</span></TableCell>
            <TableCell className="px-4"><StatusDot status={user.state} /></TableCell>
            <TableCell className="px-4 text-muted-foreground @max-3xl:hidden">{user.last_active_at ? formatRelative(user.last_active_at) : "Never"}</TableCell>
            <TableCell className="px-4 text-right text-muted-foreground @max-xl:hidden">{formatDate(user.created_at)}</TableCell>
        </TableRow>
    );
}

/** The users screen's finding: locked accounts first, then accounts that never verified their email. */
function userFinding(counts) {
    const locked = (counts.suspended || 0) + (counts.blocked || 0);
    if (locked) return <Finding tone="attention">{`${plural(locked, "account")} suspended or blocked · ${plural(counts.all, "account")} in all.`}</Finding>;
    if (counts.unverified) return `${formatNumber(counts.unverified)} of ${plural(counts.all, "account")} have not verified their email yet.`;
    return <Finding tone="good">{`All ${plural(counts.all, "account")} are verified and none is locked.`}</Finding>;
}

export default function UserList() {
    const [{ tab, role, q, sort, joinedFrom, joinedTo }, update] = useUrlFilters(
        { tab: TABS.map((item) => item.key), role: ROLES, q: 100, sort: SORTS.map((item) => item.key), joinedFrom: 10, joinedTo: 10 },
        { tab: "all", sort: "newest" },
    );

    const filters = { tab, q, role, sort, joinedFrom: urlDay(joinedFrom), joinedTo: urlDay(joinedTo) };
    const query = useInfiniteQuery({
        queryKey: adminKeys.userList(filters),
        queryFn: ({ pageParam }) => adminClient.listUsers({ ...filters, cursor: pageParam }),
        initialPageParam: null,
        getNextPageParam: (page) => page.nextCursor,
        ...QUERY_TIMES.live,
        retry: retryTransient,
    });

    const pages = query.data?.pages || [];
    const users = pages.flatMap((page) => page.items);
    const counts = pages[0]?.counts;
    const total = counts?.[tab];

    return (
        <>
            <PageHeader
                title="Users"
                description={counts ? userFinding(counts) : undefined}
                actions={<ExportLink kind="users" filters={filters} />}
            />

            <TabBar tabs={TABS} value={tab} onChange={(key) => update({ tab: key })} counts={counts} label="Account state" />

            <Toolbar
                active={[role, joinedFrom || joinedTo].filter(Boolean).length}
                search={<ListSearch className="" value={q} normalize={trim} onChange={(value) => update({ q: value })} label="Search users" placeholder="Username, email or id" delay={300} />}
                filters={<>
                <Select value={role || "any"} onValueChange={(value) => update({ role: value === "any" ? "" : value })}>
                    <SelectTrigger className="w-44" aria-label="Filter by role"><SelectValue /></SelectTrigger>
                    <SelectContent>
                        <SelectItem value="any">Any role</SelectItem>
                        {ROLES.map((code) => <SelectItem key={code} value={code} className="capitalize">{roleLabel(code)}</SelectItem>)}
                    </SelectContent>
                </Select>
                <DateRange id="users-joined" label="Joined" from={filters.joinedFrom} to={filters.joinedTo} fromKey="joinedFrom" toKey="joinedTo" onChange={update} />
                <Select value={sort} onValueChange={(value) => update({ sort: value })}>
                    <SelectTrigger className="w-40" aria-label="Sort users"><SelectValue /></SelectTrigger>
                    <SelectContent>
                        {SORTS.map((item) => <SelectItem key={item.key} value={item.key}>{item.label}</SelectItem>)}
                    </SelectContent>
                </Select>
                </>}
                count={total != null && <span className="text-sm text-muted-foreground">{formatNumber(total)} {total === 1 ? "user" : "users"}</span>}
            />

            <Panel bare label="Users" busy={query.isPending}>
                {query.isPending ? (
                    <TableSkeleton bare rows={8} columns={5} label="Loading users" />
                ) : query.isError ? (
                    <ListErrorLine noun="users" onRetry={() => query.refetch()} />
                ) : users.length === 0 ? (
                    <EmptyLine>{q ? `No account matches “${q}”.` : filters.joinedFrom || filters.joinedTo ? "No account joined in these dates." : "No account in this state."}</EmptyLine>
                ) : (
                    <Table variant="admin">
                        <TableHeader>
                            <TableRow>
                                <TableHead scope="col" className="px-4">User</TableHead>
                                <TableHead scope="col" className="px-4 @max-2xl:hidden">Email</TableHead>
                                <TableHead scope="col" className="px-4">State</TableHead>
                                <TableHead scope="col" className="px-4 @max-3xl:hidden">Last seen</TableHead>
                                <TableHead scope="col" className="px-4 text-right @max-xl:hidden">Joined</TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {users.map((user) => <UserRow key={user.id} user={user} />)}
                        </TableBody>
                    </Table>
                )}
            </Panel>

            {users.length > 0 && (
                <LoadMore shown={users.length} total={total} hasMore={query.hasNextPage} loading={query.isFetchingNextPage} onMore={() => query.fetchNextPage()} />
            )}
        </>
    );
}

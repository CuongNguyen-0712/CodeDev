'use client';

import Link from "next/link";
import { useState } from "react";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";

import { adminClient } from "@/clients/premium.client";
import { adminKeys } from "@/keys/admin.keys";
import { adminQueries } from "@/queries/premium.query";
import { useAdminChangeUserRole, useAdminRevokeUserSessions, useAdminSetUserStatus } from "@/mutations/premium.mutation";
import { useApp } from "@/contexts/appContext";
import { QUERY_TIMES, retryTransient } from "@/lib/queryTimes";
import { useAdmin } from "@/components/admin/adminContext";
import { ConfirmDialog } from "@/components/admin/confirmDialog";
import PageHeader from "@/components/admin/shell/pageHeader";
import { DetailPageSkeleton } from "@/components/admin/ui/adminSkeleton";
import { useCrumbName } from "@/components/admin/shell/crumbName";
import DangerZone from "@/components/admin/ui/dangerZone";
import Finding from "@/components/admin/ui/finding";
import Panel from "@/components/admin/ui/panel";
import RelTime from "@/components/admin/ui/relTime";
import ListErrorLine from "@/components/admin/ui/listErrorLine";
import { EmptyLine } from "@/components/admin/ui/listSkeleton";
import { TableSkeleton } from "@/components/admin/ui/adminSkeleton";
import LoadMore from "@/components/admin/ui/loadMore";
import TabBar from "@/components/admin/ui/tabBar";
import { useUrlFilters } from "@/components/admin/ui/useUrlFilters";
import StatusDot from "@/components/admin/ui/statusDot";
import { DateField } from "@/components/admin/ui/dateField";
import { formatDate, formatDateTime, formatMoney, formatNumber, formatRelative } from "@/components/admin/ui/format";
import { Badge } from "@/components/shadcn/badge";
import { Button } from "@/components/shadcn/button";
import { Field, FieldLabel } from "@/components/shadcn/field";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/shadcn/table";
import { cn } from "@/lib/utils";

// A tab with a `permission` needs the permission of the screen it summarises.
const TABS = [
    { key: "activity", label: "Activity" },
    { key: "learning", label: "Learning" },
    { key: "sessions", label: "Sessions" },
    { key: "roles", label: "Roles" },
    { key: "runs", label: "Runs", permission: "submission.read" },
    { key: "access", label: "Access", permission: "user.read" },
    { key: "orders", label: "Orders", permission: "order.list" },
];
const KINDS = [
    { key: "admin", label: "Admin changes" },
    { key: "session", label: "Sign-ins" },
    { key: "run", label: "Code runs" },
    { key: "submission", label: "Submissions" },
    { key: "points", label: "Points" },
    { key: "order", label: "Orders" },
];
const REASON_MIN = 10;

function Fact({ label, children }) {
    return (
        <div className="min-w-0 space-y-1 p-4">
            <dt className="text-sm text-muted-foreground">{label}</dt>
            <dd className="truncate text-sm">{children}</dd>
        </div>
    );
}

/** A header table for a detail tab: `head` is [[label, className]...]; right-align a numeric or date column with "text-right". */
function DataTable({ head, children }) {
    return (
        <Table variant="admin">
            <TableHeader>
                <TableRow>
                    {head.map(([label, className]) => <TableHead key={label} scope="col" className={cn("px-4", className)}>{label}</TableHead>)}
                </TableRow>
            </TableHeader>
            <TableBody>{children}</TableBody>
        </Table>
    );
}

function Activity({ userId }) {
    const [kinds, setKinds] = useState([]);
    const query = useInfiniteQuery({
        queryKey: adminKeys.userActivity(userId, kinds),
        queryFn: ({ pageParam }) => adminClient.getUserActivity({ userId, kinds, before: pageParam }),
        initialPageParam: null,
        getNextPageParam: (page) => page.nextBefore,
        ...QUERY_TIMES.live,
        retry: retryTransient,
    });
    const items = (query.data?.pages || []).flatMap((page) => page.items);
    const toggle = (key) => setKinds((current) => (current.includes(key) ? current.filter((kind) => kind !== key) : [...current, key]));

    return (
        <div className="space-y-3">
            <div className="flex flex-wrap gap-2" role="group" aria-label="Filter activity">
                {KINDS.map((kind) => (
                    <button
                        key={kind.key}
                        type="button"
                        aria-pressed={kinds.includes(kind.key)}
                        onClick={() => toggle(kind.key)}
                        className={cn(
                            "rounded-full border px-3 py-1 text-xs focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                            kinds.includes(kind.key) ? "border-foreground bg-foreground text-background" : "border-input text-muted-foreground hover:text-foreground"
                        )}
                    >
                        {kind.label}
                    </button>
                ))}
            </div>
            <Panel label="Activity" bare busy={query.isPending}>
                {query.isPending ? (
                    <TableSkeleton bare rows={6} columns={3} label="Loading activity" />
                ) : query.isError ? (
                    <ListErrorLine noun="activity" onRetry={() => query.refetch()} />
                ) : items.length === 0 ? (
                    <EmptyLine>No activity of this kind.</EmptyLine>
                ) : (
                    <DataTable head={[["Type", "@max-2xl:hidden"], ["Event"], ["When", "text-right"]]}>
                        {items.map((item, index) => (
                            <TableRow key={`${item.kind}-${item.at}-${index}`}>
                                <TableCell className="px-4 text-muted-foreground @max-2xl:hidden">{KINDS.find((kind) => kind.key === item.kind)?.label || item.kind}</TableCell>
                                <TableCell className="w-full max-w-0 px-4">
                                    <span className={cn("block truncate", item.kind === "admin" && "font-mono text-xs")}>{item.title}</span>
                                    {item.detail && <span className="block truncate text-xs text-muted-foreground">{item.detail}</span>}
                                </TableCell>
                                <TableCell className="px-4 text-right text-muted-foreground"><RelTime value={item.at} /></TableCell>
                            </TableRow>
                        ))}
                    </DataTable>
                )}
            </Panel>
            {items.length > 0 && <LoadMore className="mt-0" shown={items.length} hasMore={query.hasNextPage} loading={query.isFetchingNextPage} onMore={() => query.fetchNextPage()} />}
        </div>
    );
}

function Learning({ user, can }) {
    return (
        <div className="space-y-3">
            <Panel label="Courses" bare>
                {user.enrollments.length === 0 ? (
                    <EmptyLine>Not enrolled in any course.</EmptyLine>
                ) : (
                    <Table variant="admin">
                        <TableHeader>
                            <TableRow>
                                <TableHead className="px-4">Course</TableHead>
                                <TableHead className="px-4">Status</TableHead>
                                <TableHead className="px-4 text-right">Progress</TableHead>
                                <TableHead className="px-4 text-right">Last seen</TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {user.enrollments.map((row) => (
                                <TableRow key={row.course_id}>
                                    <TableCell className="w-full max-w-0 truncate px-4 py-2.5"><Link href={`/admin/courses/${encodeURIComponent(row.course_id)}`} className="text-primary-ink hover:underline">{row.title}</Link></TableCell>
                                    <TableCell className="px-4 py-2.5 capitalize text-muted-foreground">{String(row.status || "").replace("_", " ")}</TableCell>
                                    <TableCell className="px-4 py-2.5 text-right tabular-nums">{formatNumber(row.progress)}%</TableCell>
                                    <TableCell className="px-4 py-2.5 text-right text-muted-foreground">{row.last_seen ? formatRelative(row.last_seen) : "—"}</TableCell>
                                </TableRow>
                            ))}
                        </TableBody>
                    </Table>
                )}
            </Panel>
            {(can("entitlement.grant") || can("points.adjust")) && (
                <p className="text-sm text-muted-foreground">
                    Course access, points and EXP are changed on <Link href="/admin/access" className="text-primary-ink hover:underline">Access</Link>.
                </p>
            )}
        </div>
    );
}

function UserList({ label, queryKey, fetchPage, head, row, fullHref, empty }) {
    const query = useInfiniteQuery({
        queryKey,
        queryFn: ({ pageParam }) => fetchPage(pageParam),
        initialPageParam: null,
        getNextPageParam: (page) => page.nextCursor,
        ...QUERY_TIMES.live,
        retry: retryTransient,
    });
    const items = (query.data?.pages || []).flatMap((page) => page.items);
    return (
        <div className="space-y-3">
            <Panel label={label} bare busy={query.isPending}>
                {query.isPending ? (
                    <TableSkeleton bare rows={4} columns={head.length} label={`Loading ${label}`} />
                ) : query.isError ? (
                    <ListErrorLine noun={label} onRetry={() => query.refetch()} />
                ) : items.length === 0 ? (
                    <EmptyLine>{empty}</EmptyLine>
                ) : (
                    <DataTable head={head}>{items.map((item) => row(item))}</DataTable>
                )}
            </Panel>
            <div className="flex flex-wrap items-center gap-3">
                {items.length > 0 && <LoadMore className="mt-0" shown={items.length} hasMore={query.hasNextPage} loading={query.isFetchingNextPage} onMore={() => query.fetchNextPage()} />}
                <Link href={fullHref} className="text-sm text-primary-ink hover:underline">Open all {label}</Link>
            </div>
        </div>
    );
}

function Runs({ userId }) {
    return (
        <UserList
            label="runs"
            queryKey={adminKeys.runList({ tab: "all", user: userId })}
            fetchPage={(cursor) => adminClient.listRuns({ tab: "all", user: userId, cursor })}
            fullHref={`/admin/runs?tab=all&user=${encodeURIComponent(userId)}`}
            empty="No code runs in the last 7 days."
            head={[["Challenge"], ["Language", "@max-2xl:hidden"], ["Status"], ["Queued", "text-right"]]}
            row={(run) => (
                <TableRow key={run.id}>
                    <TableCell className="w-full max-w-0 px-4">
                        <Link href={`/admin/runs/${encodeURIComponent(run.id)}`} className="block truncate rounded-sm font-medium hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">{run.challenge_title}</Link>
                        <span className="block truncate text-xs text-muted-foreground @2xl:hidden">{run.language} · {run.run_type === "submit" ? "submit" : "run"}</span>
                    </TableCell>
                    <TableCell className="px-4 text-muted-foreground @max-2xl:hidden">{run.language} · {run.run_type === "submit" ? "submit" : "run"}</TableCell>
                    <TableCell className="px-4"><StatusDot status={run.status} /></TableCell>
                    <TableCell className="px-4 text-right text-muted-foreground">{formatRelative(run.created_at)}</TableCell>
                </TableRow>
            )}
        />
    );
}

function Access({ userId }) {
    return (
        <UserList
            label="course access"
            queryKey={adminKeys.enrollments({ user: userId })}
            fetchPage={(cursor) => adminClient.listEnrollments({ user: userId, cursor })}
            fullHref={`/admin/enrollments?user=${encodeURIComponent(userId)}`}
            empty="No course access."
            head={[["Course"], ["Progress"], ["Access"]]}
            row={({ course, register, entitlement }) => (
                <TableRow key={course.id}>
                    <TableCell className="w-full max-w-0 px-4"><Link href={`/admin/courses/${encodeURIComponent(course.id)}`} className="block truncate rounded-sm font-medium hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">{course.title}</Link></TableCell>
                    <TableCell className="px-4 capitalize text-muted-foreground">{register ? `${String(register.status || "enrolled").replace("_", " ")} · ${register.progress}%` : "Never opened"}</TableCell>
                    <TableCell className="px-4">{entitlement ? <span className="flex items-center gap-2"><Badge variant={entitlement.status === "active" ? "success" : "muted"}>{entitlement.status}</Badge><span className="capitalize text-muted-foreground @max-2xl:hidden">{entitlement.source.replace("_", " ")}</span></span> : <span className="text-muted-foreground">None</span>}</TableCell>
                </TableRow>
            )}
        />
    );
}

function Orders({ userId }) {
    return (
        <UserList
            label="orders"
            queryKey={adminKeys.orders({ user: userId, list: "infinite" })}
            fetchPage={(cursor) => adminClient.getOrders({ user: userId, cursor })}
            fullHref={`/admin/orders?user=${encodeURIComponent(userId)}`}
            empty="No orders."
            head={[["Course"], ["Status"], ["Total", "text-right"], ["Date", "text-right @max-2xl:hidden"]]}
            row={(order) => (
                <TableRow key={order.id}>
                    <TableCell className="w-full max-w-0 px-4"><Link href={`/admin/orders?q=${encodeURIComponent(order.id)}`} className="block truncate rounded-sm font-medium hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">{order.course_title}</Link></TableCell>
                    <TableCell className="px-4"><StatusDot status={order.status} /></TableCell>
                    <TableCell className="px-4 text-right tabular-nums">{order.payment_method === "points" ? `${order.points_total ?? 0} pts` : formatMoney(order.amount_minor, order.currency)}</TableCell>
                    <TableCell className="px-4 text-right text-muted-foreground @max-2xl:hidden">{formatDate(order.created_at)}</TableCell>
                </TableRow>
            )}
        />
    );
}

function Sessions({ user, can, onRevoke }) {
    return (
        <div className="space-y-3">
            <Panel label="Sessions" bare>
                {user.sessions.length === 0 ? (
                    <EmptyLine>No active session.</EmptyLine>
                ) : (
                    <DataTable head={[["Device"], ["IP address", "@max-2xl:hidden"], ["Signed in", "@max-2xl:hidden"], ["Last seen", "text-right"]]}>
                        {user.sessions.map((session) => (
                            <TableRow key={session.id}>
                                <TableCell className="w-full max-w-0 px-4">
                                    <span className="block truncate">{session.user_agent || "Unknown device"}</span>
                                    <span className="block truncate text-xs text-muted-foreground @2xl:hidden">{session.ip_address || "—"} · signed in {formatDate(session.created_at)}</span>
                                </TableCell>
                                <TableCell className="px-4 font-mono text-xs text-muted-foreground @max-2xl:hidden">{session.ip_address || "—"}</TableCell>
                                <TableCell className="px-4 text-muted-foreground @max-2xl:hidden">{formatDate(session.created_at)}</TableCell>
                                <TableCell className="px-4 text-right text-muted-foreground">{session.last_seen_at ? formatRelative(session.last_seen_at) : "—"}</TableCell>
                            </TableRow>
                        ))}
                    </DataTable>
                )}
            </Panel>
            {can("session.revoke") && (
                user.permissions.canRevokeSessions ? (
                    <Button variant="outline" size="sm" onClick={onRevoke} disabled={user.sessions.length === 0}>Sign out everywhere</Button>
                ) : (
                    <p className="text-sm text-muted-foreground">{user.permissions.isSelf ? "Sign yourself out from Settings." : "Only a higher role can sign this account out."}</p>
                )
            )}
        </div>
    );
}

function Roles({ user, can, onChange }) {
    const held = new Set(user.roles.map((role) => role.code));
    const assign = can("role.assign");
    return (
        <Panel label="Roles" bare>
            <DataTable head={assign ? [["Role"], ["State"], ["Actions", "w-28 text-right"]] : [["Role"], ["State"]]}>
                {user.assignableRoles.map((role) => {
                    const has = held.has(role.code);
                    return (
                        <TableRow key={role.code}>
                            <TableCell className="px-4 font-medium">{role.name}</TableCell>
                            <TableCell className="px-4 whitespace-normal text-muted-foreground">
                                {has ? "Assigned" : "Not assigned"}{!role.allowed && assign ? ` · ${role.reason}` : ""}
                            </TableCell>
                            {assign && (
                                <TableCell className="px-4 text-right">
                                    <Button variant="outline" size="sm" disabled={!role.allowed} onClick={() => onChange(role, !has)}>{has ? "Remove" : "Assign"}</Button>
                                </TableCell>
                            )}
                        </TableRow>
                    );
                })}
            </DataTable>
        </Panel>
    );
}

export default function UserDetail({ userId }) {
    const { can } = useAdmin();
    const { showAlert } = useApp();
    const { data: user, isPending, isError, refetch } = useQuery(adminQueries.user(userId));
    useCrumbName(user?.username);
    const [{ tab: urlTab }, updateUrl] = useUrlFilters({ tab: TABS.map((item) => item.key) }, { tab: "activity" });
    const [dialog, setDialog] = useState(null);
    const [until, setUntil] = useState("");
    // datetime-local wants local time; the earliest end is an hour from when the screen opened.
    const [minUntil] = useState(() => {
        const soon = new Date(Date.now() + 60 * 60 * 1000);
        return new Date(soon.getTime() - soon.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
    });
    const setStatus = useAdminSetUserStatus();
    const changeRole = useAdminChangeUserRole();
    const revokeSessions = useAdminRevokeUserSessions();

    const fail = (error) => showAlert(error?.status || 500, error?.message || "The change was not saved");
    const done = (message) => () => { showAlert(200, message); refetch(); };

    if (isPending) return <DetailPageSkeleton label="Loading user" facts={8} tabs={5} rows={6} />;
    if (isError || !user) {
        // The route id keeps an h1 for screen readers until the name is known.
        return <><PageHeader title={userId} /><Panel label="User" bare><ListErrorLine noun="user" onRetry={() => refetch()} /></Panel></>;
    }

    const tabs = TABS.filter((item) => !item.permission || can(item.permission));
    const tab = tabs.some((item) => item.key === urlTab) ? urlTab : "activity";
    const locked = user.state === "suspended" || user.state === "blocked";
    const mayChangeStatus = can("user.status") && user.permissions.canChangeStatus;
    const staff = user.roles.filter((role) => role.code !== "user" && role.code !== "student");

    const statusAction = mayChangeStatus && (locked
        ? <Button onClick={() => setDialog({ kind: "activate" })}>Activate</Button>
        : <Button onClick={() => setDialog({ kind: "suspend" })}>Suspend</Button>);
    // A direct message is an announcement to this one user (docs/notification-plan.md 3.4).
    const messageAction = can("announcement.send") && !locked && (
        <Button variant="outline" asChild>
            <Link href={`/admin/announcements/new?user=${encodeURIComponent(user.username)}`}>Send notification</Link>
        </Button>
    );
    const actions = (statusAction || messageAction) && <>{messageAction}{statusAction}</>;

    return (
        <>
            <PageHeader
                title={user.username}
                description={<Finding tone={{ blocked: "critical", suspended: "attention" }[user.state]}>{`${user.state === "blocked" ? "Blocked · " : ""}Joined ${formatDate(user.created_at)} · ${user.last_active_at ? `last active ${formatRelative(user.last_active_at)}` : "never signed in"}${user.state === "suspended" ? ` · suspended until ${formatDateTime(user.status_until)}` : ""}`}</Finding>}
                actions={actions}
            >
                <StatusDot status={user.state} />
                {staff.map((role) => <span key={role.code} className="rounded bg-muted px-1.5 py-0.5 text-xs text-muted-foreground">{role.name}</span>)}
            </PageHeader>

            <Panel label="Account facts" bare className="mb-4">
            <dl className="grid grid-cols-2 divide-border @xl:grid-cols-4 [&>div]:border-border [&>div:nth-child(n+3)]:border-t @xl:[&>div:nth-child(n+3)]:border-t-0 @xl:[&>div:nth-child(n+5)]:border-t @xl:[&>div:not(:nth-child(4n+1))]:border-l [&>div:nth-child(even)]:border-l">
                <Fact label="Email">{user.email}</Fact>
                <Fact label="Sign-in methods">{user.providers.length ? user.providers.join(", ") : "—"}</Fact>
                <Fact label="Points"><span className="tabular-nums">{formatNumber(user.points)}</span></Fact>
                <Fact label="Level"><span className="tabular-nums">{user.level}</span> <span className="text-muted-foreground">· {formatNumber(user.exp)} EXP</span></Fact>
                <Fact label="Verified">{user.email_verified ? "Yes" : "No"}</Fact>
                <Fact label="Active sessions"><span className="tabular-nums">{formatNumber(user.sessions.length)}</span></Fact>
                <Fact label="Courses"><span className="tabular-nums">{formatNumber(user.enrollments.length)}</span></Fact>
                <Fact label="Status note">{user.status_reason || "—"}</Fact>
            </dl>
            </Panel>

            <TabBar tabs={tabs} value={tab} onChange={(key) => updateUrl({ tab: key })} label="User sections" />

            <div>
                {tab === "activity" && <Activity userId={userId} />}
                {tab === "learning" && <Learning user={user} can={can} />}
                {tab === "runs" && <Runs userId={userId} />}
                {tab === "access" && <Access userId={userId} />}
                {tab === "orders" && <Orders userId={userId} />}
                {tab === "sessions" && <Sessions user={user} can={can} onRevoke={() => setDialog({ kind: "revoke" })} />}
                {tab === "roles" && <Roles user={user} can={can} onChange={(role, add) => setDialog({ kind: "role", role, add })} />}
            </div>

            {mayChangeStatus && user.state !== "blocked" && (
                <DangerZone>
                    <div className="space-y-1 p-5">
                        <h2 className="text-sm font-semibold">Block account</h2>
                        <p className="text-sm text-muted-foreground">
                            Signs {user.username} out of every session. They cannot sign in until an admin activates the account.
                        </p>
                    </div>
                    <div className="flex justify-end border-t border-destructive/30 bg-destructive-soft/40 px-5 py-3">
                        <Button variant="destructive" size="sm" onClick={() => setDialog({ kind: "block" })}>Block account</Button>
                    </div>
                </DangerZone>
            )}

            <ConfirmDialog
                open={dialog?.kind === "suspend"}
                onOpenChange={(open) => !open && setDialog(null)}
                title={`Suspend ${user.username}?`}
                description={`Signs them out of ${user.sessions.length} session${user.sessions.length === 1 ? "" : "s"}. The account opens again by itself at the end date.`}
                confirmLabel="Suspend account"
                reasonLabel="Reason"
                minReason={REASON_MIN}
                validate={() => (!until || new Date(until) <= new Date() ? "Pick an end date in the future." : null)}
                onConfirm={(reason) => setStatus.mutate(
                    { userId, status: "suspended", until: new Date(until).toISOString(), reason },
                    { onSuccess: done(`${user.username} is suspended`), onError: fail }
                )}
            >
                <Field>
                    <FieldLabel htmlFor="suspend-until">Suspended until</FieldLabel>
                    <DateField
                        id="suspend-until"
                        withTime
                        min={minUntil}
                        value={until}
                        onChange={setUntil}
                        placeholder="Pick an end date"
                        presets={[{ label: "1 day", days: 1 }, { label: "7 days", days: 7 }, { label: "30 days", days: 30 }]}
                    />
                </Field>
            </ConfirmDialog>

            <ConfirmDialog
                open={dialog?.kind === "block"}
                onOpenChange={(open) => !open && setDialog(null)}
                title={`Block ${user.username}?`}
                description="Signs them out everywhere. They cannot sign in until an admin activates the account."
                confirmLabel="Block account"
                reasonLabel="Reason"
                minReason={REASON_MIN}
                confirmPhrase={user.username}
                onConfirm={(reason) => setStatus.mutate({ userId, status: "blocked", reason }, { onSuccess: done(`${user.username} is blocked`), onError: fail })}
            />

            <ConfirmDialog
                open={dialog?.kind === "activate"}
                onOpenChange={(open) => !open && setDialog(null)}
                title={`Activate ${user.username}?`}
                description="They can sign in again at once."
                confirmLabel="Activate account"
                destructive={false}
                reasonLabel="Reason"
                minReason={REASON_MIN}
                onConfirm={(reason) => setStatus.mutate({ userId, status: "active", reason }, { onSuccess: done(`${user.username} is active`), onError: fail })}
            />

            <ConfirmDialog
                open={dialog?.kind === "revoke"}
                onOpenChange={(open) => !open && setDialog(null)}
                title={`Sign ${user.username} out everywhere?`}
                description={`Ends ${user.sessions.length} session${user.sessions.length === 1 ? "" : "s"}. They can sign in again.`}
                confirmLabel="Sign out everywhere"
                reasonLabel="Reason"
                minReason={REASON_MIN}
                onConfirm={(reason) => revokeSessions.mutate({ userId, reason }, { onSuccess: done("Signed out of every session"), onError: fail })}
            />

            <ConfirmDialog
                open={dialog?.kind === "role"}
                onOpenChange={(open) => !open && setDialog(null)}
                title={dialog?.add ? `Give ${user.username} the ${dialog?.role?.name} role?` : `Remove the ${dialog?.role?.name} role from ${user.username}?`}
                description="Their sessions end so the new permissions apply at the next sign-in."
                confirmLabel={dialog?.add ? "Assign role" : "Remove role"}
                destructive={!dialog?.add}
                reasonLabel="Reason"
                minReason={REASON_MIN}
                confirmPhrase={dialog?.role && Number(dialog.role.rank) >= 80 ? user.username : undefined}
                onConfirm={(reason) => changeRole.mutate(
                    { userId, role: dialog.role.code, add: dialog.add, reason },
                    { onSuccess: done(dialog.add ? "Role assigned" : "Role removed"), onError: fail }
                )}
            />
        </>
    );
}

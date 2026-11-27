'use client';

import Link from "next/link";
import { Fragment, useState } from "react";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";

import { useApp } from "@/contexts/appContext";
import { useAdmin } from "@/components/admin/adminContext";
import { adminQueries } from "@/queries/premium.query";
import { formatNumber } from "@/components/admin/ui/format";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/shadcn/sheet";
import { Skeleton } from "@/components/shadcn/skeleton";
import { useAdminRefund } from "@/mutations/premium.mutation";

import { formatMoney } from "@/components/admin/courseAdmin";
import { ConfirmDialog } from "@/components/admin/confirmDialog";
import { ErrorReload } from "@/components/ui/error";
import { Badge } from "@/components/shadcn/badge";
import { Button } from "@/components/shadcn/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/shadcn/table";
import RowAction from "@/components/admin/ui/rowAction";
import { TableSkeleton } from "@/components/admin/ui/adminSkeleton";
import ListSearch from "@/components/admin/ui/listSearch";
import DateRange, { urlDay } from "@/components/admin/ui/dateRange";
import { useUrlFilters } from "@/components/admin/ui/useUrlFilters";
import ExportLink from "@/components/admin/ui/exportLink";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/shadcn/select";

import { LuInfo, LuUndo2 } from "react-icons/lu";

const STATUS_VARIANT = { completed: "success", pending: "info", failed: "destructive", cancelled: "muted", expired: "muted", refunded: "warning" };
const STATUSES = Object.keys(STATUS_VARIANT);
const formatDateTime = (value) => (value ? new Date(value).toLocaleString() : "-");

function Loading() {
    return <TableSkeleton rows={6} columns={6} label="Loading orders" />;
}

const itemPrice = (item, order) => (order.payment_method === "points" ? `${item.points ?? 0} pts` : item.amount_minor == null ? "-" : formatMoney(item.amount_minor, order.currency));

function OrderSheet({ id, onClose }) {
    const { data, isPending, isError, refetch } = useQuery(adminQueries.order(id));
    const order = data?.order;
    return (
        <Sheet open={Boolean(id)} onOpenChange={(open) => !open && onClose()}>
            <SheetContent className="w-full overflow-y-auto sm:max-w-xl">
                <SheetHeader>
                    <SheetTitle className="text-base">Order</SheetTitle>
                    <SheetDescription className="break-all font-mono text-xs">{id}</SheetDescription>
                </SheetHeader>
                <div className="space-y-5 px-4 pb-6">
                    {isPending && <Skeleton className="h-40 w-full" />}
                    {isError && <ErrorReload refetch={refetch} />}
                    {order && (
                        <>
                            <dl className="grid grid-cols-[7rem_minmax(0,1fr)] gap-y-2 text-sm">
                                <dt className="text-muted-foreground">Status</dt>
                                <dd><Badge variant={STATUS_VARIANT[order.status] || "muted"}>{order.status}</Badge>{order.failure_reason && <span className="ml-2 text-xs text-muted-foreground">{order.failure_reason}</span>}</dd>
                                <dt className="text-muted-foreground">Buyer</dt>
                                <dd className="min-w-0 break-words">
                                    <Link href={`/admin/users/${encodeURIComponent(order.user_public_id)}`} className="text-primary-ink hover:underline">{order.username}</Link>
                                    <span className="block text-xs text-muted-foreground">{order.email}</span>
                                </dd>
                                <dt className="text-muted-foreground">Method</dt><dd>{order.payment_method === "points" ? "Points" : "Online payment"}</dd>
                                <dt className="text-muted-foreground">Total</dt><dd className="tabular-nums">{order.payment_method === "points" ? `${order.points_total ?? 0} pts` : formatMoney(order.amount_minor, order.currency)}</dd>
                                {[["created_at", "Created"], ["paid_at", "Paid"], ["failed_at", "Failed"], ["cancelled_at", "Cancelled"], ["refunded_at", "Refunded"], ["expires_at", "Expires"]]
                                    .filter(([key]) => order[key])
                                    .map(([key, label]) => <Fragment key={key}><dt className="text-muted-foreground">{label}</dt><dd>{formatDateTime(order[key])}</dd></Fragment>)}
                            </dl>
                            <section aria-label="Items">
                                <h3 className="mb-1 text-sm font-medium">Items</h3>
                                <ul className="divide-y divide-border text-sm">
                                    {data.items.map((item) => (
                                        <li key={item.course_id} className="flex justify-between gap-3 py-1.5">
                                            <Link href={`/admin/courses/${encodeURIComponent(item.course_id)}`} className="min-w-0 truncate hover:underline">{item.title}</Link>
                                            <span className="tabular-nums text-muted-foreground">{itemPrice(item, order)}</span>
                                        </li>
                                    ))}
                                </ul>
                            </section>
                            <section aria-label="Payments">
                                <h3 className="mb-1 text-sm font-medium">Payments</h3>
                                {data.payments.length === 0 ? <p className="text-sm text-muted-foreground">No payment attempt.</p> : (
                                    <ul className="divide-y divide-border text-sm">
                                        {data.payments.map((payment) => (
                                            <li key={payment.id} className="py-1.5">
                                                <span className="flex justify-between gap-3"><span>{payment.provider} · {payment.status}</span><span className="tabular-nums">{formatMoney(payment.amount_minor, payment.currency)}</span></span>
                                                <span className="block break-all font-mono text-xs text-muted-foreground">{payment.provider_ref || payment.id}{payment.failure_code ? ` · ${payment.failure_code}` : ""}</span>
                                            </li>
                                        ))}
                                    </ul>
                                )}
                            </section>
                            <section aria-label="Payment events">
                                <h3 className="mb-1 text-sm font-medium">Payment events</h3>
                                {data.events.length === 0 ? <p className="text-sm text-muted-foreground">No webhook received.</p> : (
                                    <ul className="divide-y divide-border text-sm">
                                        {data.events.map((event, index) => (
                                            <li key={index} className="flex justify-between gap-3 py-1.5">
                                                <span>{event.event_type} <span className="text-muted-foreground">· {event.result || "pending"}</span></span>
                                                <span className="whitespace-nowrap text-muted-foreground">{formatDateTime(event.received_at)}</span>
                                            </li>
                                        ))}
                                    </ul>
                                )}
                            </section>
                        </>
                    )}
                </div>
            </SheetContent>
        </Sheet>
    );
}

export default function OrdersAdmin() {
    const { can } = useAdmin();
    const { showAlert } = useApp();
    const [{ q, status, from, to, user }, update] = useUrlFilters({ q: 100, status: STATUSES, from: 10, to: 10, user: 64 });
    const filters = { q, status, from: urlDay(from), to: urlDay(to), user };
    const filtered = Object.values(filters).some(Boolean);
    const query = useInfiniteQuery(adminQueries.orders(filters));
    const { isPending, isError, refetch } = query;
    const pages = query.data?.pages || [];
    const data = pages.flatMap((page) => page.items);
    const total = pages[0]?.total;
    const refund = useAdminRefund();
    const [refunding, setRefunding] = useState(null);
    const [opened, setOpened] = useState(null);

    const filterBar = (
        <ListSearch value={q} onChange={(value) => update({ q: value })} label="Order id or buyer username" delay={300}>
            <Select value={status || "any"} onValueChange={(value) => update({ status: value === "any" ? "" : value })}>
                <SelectTrigger className="w-40" aria-label="Filter by status"><SelectValue /></SelectTrigger>
                <SelectContent>
                    <SelectItem value="any">Any status</SelectItem>
                    {STATUSES.map((value) => <SelectItem key={value} value={value} className="capitalize">{value}</SelectItem>)}
                </SelectContent>
            </Select>
            <DateRange id="orders-date" label="Order date" from={filters.from} to={filters.to} onChange={update} />
            {filtered && <Button variant="ghost" size="sm" onClick={() => update({ q: "", status: "", from: "", to: "", user: "" })}>Clear filters</Button>}
            <ExportLink kind="orders" filters={filters} />
        </ListSearch>
    );

    if (isPending) return <>{filterBar}<Loading /></>;
    if (isError) return <>{filterBar}<ErrorReload refetch={refetch} /></>;

    const doRefund = (order, reason) => {
        refund.mutate(
            { orderId: order.id, reason },
            {
                onSuccess: (result) => showAlert(200, `Refunded. New balance: ${result.balanceAfter} pts`),
                onError: (error) => showAlert(error?.status || 500, error?.message || "Refund failed"),
            }
        );
    };

    return (
        <>
        {filterBar}
        <Table>
            <TableHeader>
                <TableRow>
                    <TableHead className="@max-2xl:hidden">Date</TableHead>
                    <TableHead>User</TableHead>
                    <TableHead className="@max-2xl:hidden">Course</TableHead>
                    <TableHead className="@max-2xl:hidden">Method</TableHead>
                    <TableHead className="text-right">Amount</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead><span className="sr-only">Actions</span></TableHead>
                </TableRow>
            </TableHeader>
            <TableBody>
                {data.length === 0 && filtered && (
                    <TableRow>
                        <TableCell colSpan={7} className="py-6 text-center text-muted-foreground">No order matches these filters.</TableCell>
                    </TableRow>
                )}
                {data.length === 0 && !filtered && (
                    <TableRow>
                        <TableCell colSpan={7} className="py-6 text-center text-muted-foreground">
                            No orders yet. Prices are set per course under{" "}
                            <Link href="/admin/courses" className="font-medium text-primary-ink hover:underline">Courses</Link>.
                        </TableCell>
                    </TableRow>
                )}
                {data.map((order) => (
                    <TableRow key={order.id} className="cursor-pointer" onClick={() => setOpened(order.id)}>
                        <TableCell className="whitespace-nowrap @max-2xl:hidden">{formatDateTime(order.created_at)}</TableCell>
                        <TableCell>
                            <Link href={`/admin/users/${encodeURIComponent(order.user_public_id)}`} className="font-medium text-primary-ink hover:underline" onClick={(event) => event.stopPropagation()}>
                                {order.username}
                            </Link>
                        </TableCell>
                        <TableCell className="max-w-56 truncate @max-2xl:hidden">{order.course_title}</TableCell>
                        <TableCell className="@max-2xl:hidden">{order.payment_method === "points" ? "Points" : "Online payment"}</TableCell>
                        <TableCell className="text-right tabular-nums">
                            {order.payment_method === "points" ? `${order.points_total} pts` : formatMoney(order.amount_minor, order.currency)}
                        </TableCell>
                        <TableCell>
                            <Badge variant={STATUS_VARIANT[order.status] || "muted"}>{order.status}</Badge>
                            {order.failure_reason === "already_owned_refund_required" && order.status !== "refunded" && (
                                <span className="ml-2 text-xs text-warning">refund needed</span>
                            )}
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-right" onClick={(event) => event.stopPropagation()}>
                            <RowAction icon={LuInfo} label="Details" target={`${order.username}, ${order.course_title}`} onClick={() => setOpened(order.id)} />
                            {can("order.refund") && order.payment_method === "points" && order.status === "completed" && (
                                <RowAction icon={LuUndo2} label="Refund" target={`${order.username}, ${order.course_title}`} tone="danger" disabled={refund.isPending} onClick={() => setRefunding(order)} />
                            )}
                        </TableCell>
                    </TableRow>
                ))}
            </TableBody>
        </Table>

        {data.length > 0 && (
            <div className="mt-4 flex items-center justify-center gap-3">
                <span className="text-sm text-muted-foreground">{formatNumber(data.length)} of {formatNumber(total)}</span>
                {query.hasNextPage && (
                    <Button variant="outline" size="sm" onClick={() => query.fetchNextPage()} disabled={query.isFetchingNextPage}>
                        {query.isFetchingNextPage ? "Loading…" : "Load more"}
                    </Button>
                )}
            </div>
        )}

        <OrderSheet id={opened} onClose={() => setOpened(null)} />

        <ConfirmDialog
            open={Boolean(refunding)}
            onOpenChange={(open) => !open && setRefunding(null)}
            title="Refund this order?"
            description={`${refunding?.points_total} pts go back to ${refunding?.username} and their access to "${refunding?.course_title}" is revoked.`}
            confirmLabel="Refund and revoke"
            reasonLabel="Reason for the refund"
            onConfirm={(reason) => doRefund(refunding, reason)}
        />
        </>
    );
}

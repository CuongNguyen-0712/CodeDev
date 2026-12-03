'use client';

import Link from "next/link";
import { Fragment, useState } from "react";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";

import { useApp } from "@/contexts/appContext";
import { useAdmin } from "@/components/admin/adminContext";
import { adminQueries } from "@/queries/premium.query";
import PageHeader from "@/components/admin/shell/pageHeader";
import LoadMore from "@/components/admin/ui/loadMore";
import Panel from "@/components/admin/ui/panel";
import Toolbar from "@/components/admin/ui/toolbar";
import RelTime from "@/components/admin/ui/relTime";
import { OrdersFinding } from "@/components/admin/ui/pageFindings";
import { formatDateTime, formatMoney } from "@/components/admin/ui/format";
import DetailSheet from "@/components/admin/ui/detailSheet";
import { Skeleton } from "@/components/shadcn/skeleton";
import { useAdminRefund } from "@/mutations/premium.mutation";

import { ConfirmDialog } from "@/components/admin/confirmDialog";
import { ErrorReload } from "@/components/ui/error";
import { Badge } from "@/components/shadcn/badge";
import { Button } from "@/components/shadcn/button";
import { Field, FieldLabel } from "@/components/shadcn/field";
import { Input } from "@/components/shadcn/input";
import RowAction from "@/components/admin/ui/rowAction";
import { EmptyLine } from "@/components/admin/ui/listSkeleton";
import { TableSkeleton } from "@/components/admin/ui/adminSkeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/shadcn/table";
import ListErrorLine from "@/components/admin/ui/listErrorLine";
import StatusDot from "@/components/admin/ui/statusDot";
import ListSearch from "@/components/admin/ui/listSearch";
import DateRange, { urlDay } from "@/components/admin/ui/dateRange";
import { useUrlFilters } from "@/components/admin/ui/useUrlFilters";
import { ScopeChip } from "@/components/admin/ui/scopeChip";
import ExportLink from "@/components/admin/ui/exportLink";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/shadcn/select";

import { LuUndo2 } from "react-icons/lu";

const STATUS_VARIANT = { completed: "success", pending: "info", failed: "destructive", cancelled: "muted", expired: "muted", refunded: "warning" };
const STATUSES = Object.keys(STATUS_VARIANT);
const REFUND_REQUIRED = ["already_owned_refund_required", "underpaid_refund_required"];

const needsRefund = (order) => REFUND_REQUIRED.includes(order.failure_reason) && order.status !== "refunded";
// Money orders: completed, or paid but flagged. Stripe refunds by API, the others by a recorded bank transfer.
const canRefund = (order) => order.status !== "refunded" && (order.payment_method === "points" ? order.status === "completed" : order.payment_method === "gateway" && (order.status === "completed" || needsRefund(order)));

const itemPrice = (item, order) => (order.payment_method === "points" ? `${item.points ?? 0} pts` : item.amount_minor == null ? "-" : formatMoney(item.amount_minor, order.currency));

function Status({ order }) {
    return (
        <span className="inline-flex flex-wrap items-center gap-x-2">
            <StatusDot status={order.status} />
            {needsRefund(order) && <span className="text-xs text-warning">refund needed</span>}
        </span>
    );
}

function OrderSheetSkeleton() {
    return (
        <div role="status" aria-label="Loading order" className="space-y-5">
            <div className="space-y-2.5">{Array.from({ length: 6 }, (_, index) => <div key={index} className="flex gap-6"><Skeleton className="h-4 w-20" /><Skeleton className="h-4 w-40" /></div>)}</div>
            <TableSkeleton decorative rows={2} columns={2} label="Loading items" />
            <TableSkeleton decorative rows={1} columns={3} label="Loading payments" />
        </div>
    );
}

function OrderSheet({ id, onClose }) {
    const { data, isPending, isError, refetch } = useQuery(adminQueries.order(id));
    const order = data?.order;
    return (
        <DetailSheet
            open={Boolean(id)}
            onOpenChange={(open) => !open && onClose()}
            title="Order"
            description={<span className="break-all font-mono text-xs">{id}</span>}
        >
            {isPending && <OrderSheetSkeleton />}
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
                        <h3 className="mb-2 text-sm font-medium">Items</h3>
                        <div className="overflow-hidden rounded-lg border border-border">
                            <Table variant="admin">
                                <TableHeader><TableRow><TableHead scope="col" className="px-3">Course</TableHead><TableHead scope="col" className="px-3 text-right">Price</TableHead></TableRow></TableHeader>
                                <TableBody>
                                    {data.items.map((item) => (
                                        <TableRow key={item.course_id}>
                                            <TableCell className="w-full max-w-0 px-3"><Link href={`/admin/courses/${encodeURIComponent(item.course_id)}`} title={item.title} className="block truncate hover:underline">{item.title}</Link></TableCell>
                                            <TableCell className="px-3 text-right tabular-nums">{itemPrice(item, order)}</TableCell>
                                        </TableRow>
                                    ))}
                                </TableBody>
                            </Table>
                        </div>
                    </section>
                    <section aria-label="Payments">
                        <h3 className="mb-2 text-sm font-medium">Payments</h3>
                        {data.payments.length === 0 ? <p className="text-sm text-muted-foreground">No payment attempt.</p> : (
                            <div className="overflow-hidden rounded-lg border border-border">
                                <Table variant="admin">
                                    <TableHeader><TableRow><TableHead scope="col" className="px-3">Provider</TableHead><TableHead scope="col" className="px-3">Status</TableHead><TableHead scope="col" className="px-3 text-right">Amount</TableHead></TableRow></TableHeader>
                                    <TableBody>
                                        {data.payments.map((payment) => (
                                            <TableRow key={payment.id}>
                                                <TableCell className="w-full max-w-0 px-3">
                                                    <span className="block truncate">{payment.provider}</span>
                                                    <span className="block truncate font-mono text-xs text-muted-foreground" title={payment.provider_ref || payment.id}>{payment.provider_ref || payment.id}</span>
                                                </TableCell>
                                                <TableCell className="px-3"><StatusDot status={payment.status} />{payment.failure_code && <span className="block text-xs text-muted-foreground">{payment.failure_code}</span>}</TableCell>
                                                <TableCell className="px-3 text-right tabular-nums">{formatMoney(payment.amount_minor, payment.currency)}</TableCell>
                                            </TableRow>
                                        ))}
                                    </TableBody>
                                </Table>
                            </div>
                        )}
                    </section>
                    <section aria-label="Payment events">
                        <h3 className="mb-2 text-sm font-medium">Payment events</h3>
                        {data.events.length === 0 ? <p className="text-sm text-muted-foreground">No webhook received.</p> : (
                            <div className="overflow-hidden rounded-lg border border-border">
                                <Table variant="admin">
                                    <TableHeader><TableRow><TableHead scope="col" className="px-3">Event</TableHead><TableHead scope="col" className="px-3">Result</TableHead><TableHead scope="col" className="px-3 text-right">Received</TableHead></TableRow></TableHeader>
                                    <TableBody>
                                        {data.events.map((event, index) => (
                                            <TableRow key={index}>
                                                <TableCell className="px-3">{event.event_type}</TableCell>
                                                <TableCell className="px-3 text-muted-foreground">{event.result || "pending"}</TableCell>
                                                <TableCell className="px-3 text-right text-muted-foreground">{formatDateTime(event.received_at)}</TableCell>
                                            </TableRow>
                                        ))}
                                    </TableBody>
                                </Table>
                            </div>
                        )}
                    </section>
                </>
            )}
        </DetailSheet>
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
    const [transferReference, setTransferReference] = useState("");
    const [opened, setOpened] = useState(null);

    const filterBar = (
        <Toolbar
            active={[status, filters.from || filters.to, user].filter(Boolean).length}
            search={<ListSearch className="" value={q} onChange={(value) => update({ q: value })} label="Order id or buyer username" delay={300} />}
            filters={<>
            {user && <ScopeChip kind="Buyer" label={data[0]?.username ?? user} onClear={() => update({ user: "" })} />}
            <Select value={status || "any"} onValueChange={(value) => update({ status: value === "any" ? "" : value })}>
                <SelectTrigger className="w-40" aria-label="Filter by status"><SelectValue /></SelectTrigger>
                <SelectContent>
                    <SelectItem value="any">Any status</SelectItem>
                    {STATUSES.map((value) => <SelectItem key={value} value={value} className="capitalize">{value}</SelectItem>)}
                </SelectContent>
            </Select>
            <DateRange id="orders-date" label="Order date" from={filters.from} to={filters.to} onChange={update} />
            {filtered && <Button variant="ghost" size="sm" onClick={() => update({ q: "", status: "", from: "", to: "", user: "" })}>Clear filters</Button>}
            </>}
        />
    );

    const isStripe = refunding?.provider === "stripe";
    const manual = refunding?.payment_method === "gateway" && !isStripe;
    const quote = useQuery(adminQueries.refundQuote(manual ? refunding?.id : null));

    const doRefund = (order, reason) => {
        refund.mutate(
            { orderId: order.id, reason, transferReference: manual ? transferReference.trim() : undefined },
            {
                onSuccess: (result) => showAlert(200, order.payment_method === "points"
                    ? `Refunded. New balance: ${result.balanceAfter} pts`
                    : result.status === "pending" ? "Refund requested, waiting for Stripe" : `Refunded ${formatMoney(result.amountRefunded, order.currency)}`),
                onError: (error) => showAlert(error?.status || 500, error?.message || "Refund failed"),
            }
        );
    };

    return (
        <>
        <PageHeader title="Orders" description={<OrdersFinding fallback="Course purchases with points and online payment." />} actions={<ExportLink kind="orders" filters={filters} />} />
        {filterBar}
        <Panel bare label="Orders" busy={isPending}>
            {isPending ? (
                <TableSkeleton bare rows={8} columns={5} label="Loading orders" />
            ) : isError ? (
                <ListErrorLine noun="orders" onRetry={() => refetch()} />
            ) : data.length === 0 ? (
                <EmptyLine>
                    {filtered ? "No order matches these filters." : (
                        <>No orders yet. Prices are set per course under <Link href="/admin/courses" className="font-medium text-primary-ink hover:underline">Courses</Link>.</>
                    )}
                </EmptyLine>
            ) : (
                <Table variant="admin">
                    <TableHeader>
                        <TableRow>
                            <TableHead scope="col" className="px-4">Course</TableHead>
                            <TableHead scope="col" className="px-4 @max-2xl:hidden">Buyer</TableHead>
                            <TableHead scope="col" className="px-4 @max-2xl:hidden">Method</TableHead>
                            <TableHead scope="col" className="px-4">Status</TableHead>
                            <TableHead scope="col" className="px-4 text-right">Total</TableHead>
                            <TableHead scope="col" className="px-4 text-right @max-xl:hidden">Created</TableHead>
                            {can("order.refund") && <TableHead scope="col" className="px-2"><span className="sr-only">Actions</span></TableHead>}
                        </TableRow>
                    </TableHeader>
                    <TableBody>
                        {data.map((order) => (
                            <TableRow key={order.id} onClick={() => setOpened(order.id)} className="cursor-pointer">
                                <TableCell className="w-full max-w-0 px-4">
                                    <button
                                        type="button"
                                        aria-label={`Open order ${order.course_title}, ${order.username}`}
                                        onClick={(event) => { event.stopPropagation(); setOpened(order.id); }}
                                        className="block w-full truncate rounded-sm text-left font-medium focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                                    >
                                        {order.course_title}
                                    </button>
                                    <span className="block truncate text-xs text-muted-foreground @2xl:hidden">{order.username} · {order.payment_method === "points" ? "Points" : "Online payment"}</span>
                                </TableCell>
                                <TableCell className="px-4 @max-2xl:hidden">{order.username}</TableCell>
                                <TableCell className="px-4 text-muted-foreground @max-2xl:hidden">{order.payment_method === "points" ? "Points" : "Online payment"}</TableCell>
                                <TableCell className="px-4"><Status order={order} /></TableCell>
                                <TableCell className="px-4 text-right tabular-nums">
                                    {order.payment_method === "points" ? `${order.points_total} pts` : formatMoney(order.amount_minor, order.currency)}
                                </TableCell>
                                <TableCell className="px-4 text-right text-muted-foreground @max-xl:hidden"><RelTime plain value={order.created_at} /></TableCell>
                                {can("order.refund") && (
                                    <TableCell className="px-2 text-right" onClick={(event) => event.stopPropagation()}>
                                        {canRefund(order) && <RowAction icon={LuUndo2} label="Refund" target={`${order.username}, ${order.course_title}`} tone="danger" disabled={refund.isPending} onClick={() => setRefunding(order)} />}
                                    </TableCell>
                                )}
                            </TableRow>
                        ))}
                    </TableBody>
                </Table>
            )}
        </Panel>

        {!isPending && !isError && data.length > 0 && (
            <LoadMore shown={data.length} total={total} hasMore={query.hasNextPage} loading={query.isFetchingNextPage} onMore={() => query.fetchNextPage()} />
        )}

        <OrderSheet id={opened} onClose={() => setOpened(null)} />

        <ConfirmDialog
            open={Boolean(refunding)}
            onOpenChange={(open) => !open && setRefunding(null)}
            title="Refund this order?"
            description={
                refunding?.payment_method === "points" ? `${refunding?.points_total} pts go back to ${refunding?.username} and their access to "${refunding?.course_title}" is revoked.`
                    : isStripe ? `Stripe refunds ${formatMoney(refunding?.amount_minor, refunding?.currency)} to ${refunding?.username}'s card and their access to "${refunding?.course_title}" is revoked.`
                        : quote.isError ? "Could not read the amount the provider received. Close this dialog and try again."
                            : quote.isPending ? "Checking the amount the provider received…"
                                : `${refunding?.provider === "payos" ? "payOS" : "The provider"} received ${formatMoney(quote.data.amountReceived, quote.data.currency)}. Transfer exactly this amount back to ${refunding?.username} first, then record it here. Their access to "${refunding?.course_title}" is revoked.`
            }
            confirmDisabled={manual && !quote.data}
            confirmLabel="Refund and revoke"
            reasonLabel="Reason for the refund"
            validate={() => (manual && transferReference.trim().length < 3 ? "Enter the bank transfer reference (3 to 100 characters)." : null)}
            onCancel={() => setTransferReference("")}
            onConfirm={(reason) => { doRefund(refunding, reason); setTransferReference(""); }}
        >
            {manual && (
                <Field>
                    <FieldLabel htmlFor="refund-transfer-reference">Bank transfer reference</FieldLabel>
                    <Input id="refund-transfer-reference" value={transferReference} onChange={(event) => setTransferReference(event.target.value)} maxLength={100} autoComplete="off" />
                </Field>
            )}
        </ConfirmDialog>
        </>
    );
}

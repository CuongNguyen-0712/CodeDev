'use client';

import Link from "next/link";
import { useInfiniteQuery } from "@tanstack/react-query";

import { adminClient } from "@/clients/premium.client";
import DateRange, { urlDay } from "@/components/admin/ui/dateRange";
import { formatDateTime, formatMoney } from "@/components/admin/ui/format";
import Panel from "@/components/admin/ui/panel";
import Toolbar from "@/components/admin/ui/toolbar";
import StatusDot from "@/components/admin/ui/statusDot";
import ListSearch from "@/components/admin/ui/listSearch";
import ListErrorLine from "@/components/admin/ui/listErrorLine";
import { EmptyLine } from "@/components/admin/ui/listSkeleton";
import { TableSkeleton } from "@/components/admin/ui/adminSkeleton";
import LoadMore from "@/components/admin/ui/loadMore";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/shadcn/table";
import TabBar from "@/components/admin/ui/tabBar";
import { useUrlFilters } from "@/components/admin/ui/useUrlFilters";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/shadcn/select";
import { adminKeys } from "@/keys/admin.keys";
import { QUERY_TIMES, retryTransient } from "@/lib/queryTimes";

const TABS = [{ key: "payments", label: "Payments" }, { key: "webhooks", label: "Webhooks" }];
const PAYMENT_STATUSES = ["pending", "succeeded", "failed", "cancelled", "refunded", "disputed"];
// Payment status -> the shared StatusDot vocabulary.
const DOT = { pending: "queued", succeeded: "completed", failed: "failed", cancelled: "cancelled", refunded: "degraded", disputed: "failed" };
const providerKey = (text) => text.trim().toLowerCase();
const orderHref = (id) => `/admin/orders?q=${encodeURIComponent(id)}`;
const LINK = "block truncate rounded-sm font-medium hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none";

function PaymentRow({ payment }) {
    return (
        <TableRow>
            <TableCell className="px-4 tabular-nums">
                <Link href={orderHref(payment.order_public_id)} className={LINK} aria-label={`Order ${payment.order_public_id}, ${formatMoney(Number(payment.amount_minor), payment.currency)}`}>{formatMoney(Number(payment.amount_minor), payment.currency)}</Link>
                <span className="block truncate text-xs text-muted-foreground @2xl:hidden">{payment.username} · {payment.provider}</span>
            </TableCell>
            <TableCell className="px-4"><StatusDot status={DOT[payment.status]} label={payment.status} className="capitalize" />{payment.failure_code && <span className="block text-xs text-muted-foreground">{payment.failure_code}</span>}</TableCell>
            <TableCell className="px-4 @max-2xl:hidden">{payment.username}</TableCell>
            <TableCell className="px-4 text-muted-foreground @max-2xl:hidden">{payment.provider}</TableCell>
            <TableCell className="w-full max-w-0 px-4 font-mono text-xs text-muted-foreground @max-3xl:hidden"><span className="block truncate" title={payment.order_public_id}>{payment.order_public_id}</span></TableCell>
            <TableCell className="px-4 text-right text-muted-foreground">
                {formatDateTime(payment.created_at)}
                {(payment.refunded_at || payment.succeeded_at) && <span className="block text-xs">{payment.refunded_at ? "Refunded" : "Paid"} {formatDateTime(payment.refunded_at || payment.succeeded_at)}</span>}
            </TableCell>
        </TableRow>
    );
}

function EventRow({ event }) {
    return (
        <TableRow>
            <TableCell className="px-4">
                {event.order_public_id ? <Link href={orderHref(event.order_public_id)} className={LINK}>{event.event_type}</Link> : <span className="font-medium">{event.event_type}</span>}
            </TableCell>
            <TableCell className="px-4 text-muted-foreground @max-2xl:hidden">{event.provider}</TableCell>
            <TableCell className="px-4">{event.processed_at ? <span className="text-muted-foreground">{event.result || "no result"}</span> : <StatusDot status="degraded" label="Unprocessed" />}</TableCell>
            <TableCell className="w-full max-w-0 px-4 font-mono text-xs text-muted-foreground @max-3xl:hidden"><span className="block truncate" title={event.payment_public_id || undefined}>{event.payment_public_id || "no matching payment"}</span></TableCell>
            <TableCell className="px-4 text-right text-muted-foreground">
                {formatDateTime(event.received_at)}
                {event.processed_at && <span className="block text-xs">Processed {formatDateTime(event.processed_at)}</span>}
            </TableCell>
        </TableRow>
    );
}

export default function PaymentsPage() {
    const [{ tab, status, provider, from, to }, update] = useUrlFilters(
        { tab: TABS.map((item) => item.key), status: [...PAYMENT_STATUSES, "unprocessed"], provider: 30, from: 10, to: 10 },
        { tab: "payments" },
    );
    const webhooks = tab === "webhooks";
    // "unprocessed" only exists on the webhooks tab, the payment statuses only on the payments tab.
    const effectiveStatus = webhooks === (status === "unprocessed") ? status : "";
    const filters = { tab, status: effectiveStatus, provider: provider.trim(), from: urlDay(from), to: urlDay(to) };
    const query = useInfiniteQuery({
        queryKey: adminKeys.payments(filters),
        queryFn: ({ pageParam }) => adminClient.listPayments({ ...filters, cursor: pageParam }),
        initialPageParam: null,
        getNextPageParam: (page) => page.nextCursor,
        ...QUERY_TIMES.live,
        retry: retryTransient,
    });
    const items = (query.data?.pages || []).flatMap((page) => page.items);
    const options = webhooks ? ["unprocessed"] : PAYMENT_STATUSES;

    return (
        <>
            <TabBar tabs={TABS} value={tab} onChange={(key) => update({ tab: key, status: "" })} label="Payments view" />

            <Toolbar
                active={[effectiveStatus, filters.from || filters.to].filter(Boolean).length}
                search={<ListSearch className="" value={provider} normalize={providerKey} onChange={(value) => update({ provider: value })} label="Filter by provider" placeholder="Provider" maxLength={30} inputClassName="w-full @xl:w-40" delay={300} />}
                filters={<>
                <Select value={effectiveStatus || "any"} onValueChange={(value) => update({ status: value === "any" ? "" : value })}>
                    <SelectTrigger className="w-44 capitalize" aria-label="Filter by status"><SelectValue /></SelectTrigger>
                    <SelectContent>
                        <SelectItem value="any">Any status</SelectItem>
                        {options.map((value) => <SelectItem key={value} value={value} className="capitalize">{value}</SelectItem>)}
                    </SelectContent>
                </Select>
                <DateRange id="payments-range" label={webhooks ? "Received" : "Created"} from={filters.from} to={filters.to} onChange={update} />
                </>}
            />

            <Panel bare label={webhooks ? "Webhook events" : "Payments"} busy={query.isPending}>
                {query.isPending ? (
                    <TableSkeleton bare rows={8} columns={5} label={webhooks ? "Loading webhook events" : "Loading payments"} />
                ) : query.isError ? (
                    <ListErrorLine noun={webhooks ? "webhook events" : "payments"} onRetry={() => query.refetch()} />
                ) : items.length === 0 ? (
                    <EmptyLine>{webhooks ? "No webhook event matches." : "No payment matches."}</EmptyLine>
                ) : (
                    <Table variant="admin">
                        <TableHeader>
                            <TableRow>
                                {webhooks ? (
                                    <>
                                        <TableHead scope="col" className="px-4">Event</TableHead>
                                        <TableHead scope="col" className="px-4 @max-2xl:hidden">Provider</TableHead>
                                        <TableHead scope="col" className="px-4">Result</TableHead>
                                        <TableHead scope="col" className="px-4 @max-3xl:hidden">Payment</TableHead>
                                        <TableHead scope="col" className="px-4 text-right">Received</TableHead>
                                    </>
                                ) : (
                                    <>
                                        <TableHead scope="col" className="px-4">Amount</TableHead>
                                        <TableHead scope="col" className="px-4">Status</TableHead>
                                        <TableHead scope="col" className="px-4 @max-2xl:hidden">Buyer</TableHead>
                                        <TableHead scope="col" className="px-4 @max-2xl:hidden">Provider</TableHead>
                                        <TableHead scope="col" className="px-4 @max-3xl:hidden">Order</TableHead>
                                        <TableHead scope="col" className="px-4 text-right">Created</TableHead>
                                    </>
                                )}
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {items.map((item) => (webhooks ? <EventRow key={item.id} event={item} /> : <PaymentRow key={item.public_id} payment={item} />))}
                        </TableBody>
                    </Table>
                )}
            </Panel>

            {items.length > 0 && <LoadMore shown={items.length} hasMore={query.hasNextPage} loading={query.isFetchingNextPage} onMore={() => query.fetchNextPage()} />}
        </>
    );
}

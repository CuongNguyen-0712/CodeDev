'use client';

import { useEffect, useState } from "react";
import Link from "next/link";
import { useInfiniteQuery } from "@tanstack/react-query";

import { adminClient } from "@/clients/premium.client";
import { formatMoney } from "@/components/admin/courseAdmin";
import DateRange, { urlDay } from "@/components/admin/ui/dateRange";
import { formatDateTime, formatNumber } from "@/components/admin/ui/format";
import StatusDot from "@/components/admin/ui/statusDot";
import TabBar from "@/components/admin/ui/tabBar";
import { useUrlFilters } from "@/components/admin/ui/useUrlFilters";
import { Button } from "@/components/shadcn/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/shadcn/select";
import { Skeleton } from "@/components/shadcn/skeleton";
import { adminKeys } from "@/keys/admin.keys";
import { QUERY_TIMES, retryTransient } from "@/lib/queryTimes";

const TABS = [{ key: "payments", label: "Payments" }, { key: "webhooks", label: "Webhooks" }];
const PAYMENT_STATUSES = ["pending", "succeeded", "failed", "cancelled", "refunded", "disputed"];
// Payment status -> the shared StatusDot vocabulary.
const DOT = { pending: "queued", succeeded: "completed", failed: "failed", cancelled: "cancelled", refunded: "degraded", disputed: "failed" };
const orderHref = (id) => `/admin/orders?q=${encodeURIComponent(id)}`;
const ROW = "grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 px-4 py-3 hover:bg-muted/60 focus-visible:bg-muted/60 focus-visible:outline-none";

function PaymentRow({ payment }) {
    return (
        <li>
            <Link href={orderHref(payment.order_public_id)} className={ROW}>
                <span className="min-w-0">
                    <span className="flex min-w-0 items-center gap-2">
                        <span className="truncate font-medium">{formatMoney(Number(payment.amount_minor), payment.currency)}</span>
                        <StatusDot status={DOT[payment.status]} label={payment.status} className="capitalize" />
                    </span>
                    <span className="block truncate text-sm text-muted-foreground">
                        {payment.username} · {payment.provider} · {payment.order_public_id}{payment.failure_code ? ` · ${payment.failure_code}` : ""}
                    </span>
                </span>
                <span className="text-right text-sm text-muted-foreground">
                    <span className="block">{formatDateTime(payment.created_at)}</span>
                    {(payment.refunded_at || payment.succeeded_at) && (
                        <span className="block text-xs">{payment.refunded_at ? "Refunded" : "Paid"} {formatDateTime(payment.refunded_at || payment.succeeded_at)}</span>
                    )}
                </span>
            </Link>
        </li>
    );
}

function EventRow({ event }) {
    const body = (
        <>
            <span className="min-w-0">
                <span className="flex min-w-0 items-center gap-2">
                    <span className="truncate font-medium">{event.event_type}</span>
                    {!event.processed_at && <StatusDot status="degraded" label="Unprocessed" />}
                </span>
                <span className="block truncate text-sm text-muted-foreground">
                    {event.provider} · {event.result || "no result"} · {event.payment_public_id || "no matching payment"}
                </span>
            </span>
            <span className="text-right text-sm text-muted-foreground">
                <span className="block">{formatDateTime(event.received_at)}</span>
                {event.processed_at && <span className="block text-xs">Processed {formatDateTime(event.processed_at)}</span>}
            </span>
        </>
    );
    return <li>{event.order_public_id ? <Link href={orderHref(event.order_public_id)} className={ROW}>{body}</Link> : <div className={ROW}>{body}</div>}</li>;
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
    // The URL (and so the query) follows the provider box once typing pauses.
    const [providerDraft, setProviderDraft] = useState(provider);
    useEffect(() => {
        const next = providerDraft.trim().toLowerCase();
        if (next === provider) return undefined;
        const timer = setTimeout(() => update({ provider: next }), 300);
        return () => clearTimeout(timer);
    }, [providerDraft, provider, update]);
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

            <div className="mb-4 flex flex-wrap items-center gap-2">
                <Select value={effectiveStatus || "any"} onValueChange={(value) => update({ status: value === "any" ? "" : value })}>
                    <SelectTrigger className="w-44 capitalize" aria-label="Filter by status"><SelectValue /></SelectTrigger>
                    <SelectContent>
                        <SelectItem value="any">Any status</SelectItem>
                        {options.map((value) => <SelectItem key={value} value={value} className="capitalize">{value}</SelectItem>)}
                    </SelectContent>
                </Select>
                <input
                    value={providerDraft}
                    onChange={(event) => setProviderDraft(event.target.value)}
                    maxLength={30}
                    placeholder="Provider"
                    aria-label="Filter by provider"
                    className="h-9 w-36 rounded-md border border-input bg-transparent px-3 text-sm"
                />
                <DateRange id="payments-range" label={webhooks ? "Received" : "Created"} from={filters.from} to={filters.to} onChange={update} />
            </div>

            <section className="overflow-hidden rounded-lg border border-border bg-card" aria-label={webhooks ? "Webhook events" : "Payments"} aria-busy={query.isPending}>
                {query.isPending ? (
                    <ul className="divide-y divide-border">
                        {Array.from({ length: 6 }, (_, index) => <li key={index} className="px-4 py-3"><Skeleton className="h-10 w-full" /></li>)}
                    </ul>
                ) : query.isError ? (
                    <p className="p-4 text-sm">
                        Couldn&apos;t load {webhooks ? "webhook events" : "payments"}.{" "}
                        <button type="button" onClick={() => query.refetch()} className="font-medium text-primary-ink hover:underline">Retry</button>
                    </p>
                ) : items.length === 0 ? (
                    <p className="p-4 text-sm text-muted-foreground">{webhooks ? "No webhook event matches." : "No payment matches."}</p>
                ) : (
                    <ul className="divide-y divide-border">
                        {items.map((item) => (webhooks ? <EventRow key={item.id} event={item} /> : <PaymentRow key={item.public_id} payment={item} />))}
                    </ul>
                )}
            </section>

            {query.hasNextPage && (
                <div className="mt-4 flex items-center justify-center gap-3">
                    <span className="text-sm text-muted-foreground">{formatNumber(items.length)} shown</span>
                    <Button variant="outline" size="sm" onClick={() => query.fetchNextPage()} disabled={query.isFetchingNextPage}>
                        {query.isFetchingNextPage ? "Loading…" : "Load more"}
                    </Button>
                </div>
            )}
        </>
    );
}

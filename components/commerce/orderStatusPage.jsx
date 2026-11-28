'use client'

import { useEffect, useRef } from "react";
import { Link } from "@/i18n/navigation";
import { useSession } from "next-auth/react";
import { useTranslations } from "next-intl";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { commerceQueries } from "@/queries/premium.query";
import { commerceKeys } from "@/keys/commerce.keys";
import { useSyncOrder } from "@/mutations/premium.mutation";
import { cn } from "@/lib/utils";
import { imageSource } from "@/lib/media/imageSource";

import { ErrorReload } from "@/components/ui/error";
import { ImageWithFallback } from "@/components/ui/imageWithFallback";

import { Badge } from "@/components/shadcn/badge";
import { Button } from "@/components/shadcn/button";
import { Skeleton } from "@/components/shadcn/skeleton";

import {
    LuArrowLeft,
    LuCircleCheck,
    LuCircleX,
    LuClock,
    LuCreditCard,
    LuExternalLink,
    LuLoaderCircle,
    LuReceipt,
    LuRotateCcw,
    LuUndo2,
} from "react-icons/lu";

import { ORDER_METHODS, ORDER_STATUS, humanize, isSafeCheckoutUrl } from "./format";
import { useCommerceFormat } from "./useCommerceFormat";
import { StartLearningButton } from "./startLearningButton";

// The title and text of each state are commerce.order.state.<status>.title / .text.
const STATE = {
    pending: { Icon: LuClock, tone: 'warning' },
    completed: { Icon: LuCircleCheck, tone: 'success' },
    failed: { Icon: LuCircleX, tone: 'destructive' },
    cancelled: { Icon: LuCircleX, tone: 'muted' },
    expired: { Icon: LuClock, tone: 'muted' },
    refunded: { Icon: LuUndo2, tone: 'info' },
};

// Failure reasons the server writes (commerce.orders.failure_reason); others show the humanized code.
const FAILURE_REASONS = ['checkout_failed', 'already_owned_refund_required', 'underpaid_refund_required'];

const SYNCABLE = ['pending', 'expired', 'failed'];
const SYNC_LIMIT = 6;

const TONE = {
    warning: 'bg-warning-soft text-warning',
    success: 'bg-success-soft text-success',
    destructive: 'bg-destructive-soft text-destructive',
    info: 'bg-info-soft text-info',
    muted: 'bg-muted text-muted-foreground',
};

function Detail({ label, value, mono = false }) {
    if (!value) return null;
    return (
        // The label never wraps; a long value (the order id) breaks inside the card instead of running past it.
        <div className="flex items-start justify-between gap-4 px-4 py-2.5">
            <dt className="shrink-0 text-sm text-muted-foreground">{label}</dt>
            <dd className={cn("min-w-0 text-right text-sm font-medium text-foreground [overflow-wrap:anywhere]", mono && "tabular")}>{value}</dd>
        </div>
    );
}

function OrderSkeleton() {
    const t = useTranslations("commerce.order");
    return (
        <div className="flex flex-col gap-4 rounded-lg border bg-card p-6" role="status" aria-label={t("loadingOrder")}>
            <div className="flex items-center gap-3">
                <Skeleton className="size-10 rounded-md" />
                <div className="flex-1 space-y-2">
                    <Skeleton className="h-5 w-64 max-w-full" />
                    <Skeleton className="h-4 w-80 max-w-full" />
                </div>
            </div>
            <Skeleton className="h-40 w-full" />
        </div>
    );
}

export function OrderStatusPageSkeleton() {
    const t = useTranslations("commerce.order");
    return (
        <div className="mx-auto flex w-full max-w-2xl flex-col gap-6 px-4 pt-6 pb-10 sm:px-6 lg:pt-10 [&>*]:![animation:none]" role="status" aria-busy="true" aria-label={t("loadingStatus")}>
            <div>
                <div className="h-8 w-24 rounded-md border" />
            </div>
            <OrderSkeleton />
        </div>
    );
}

export default function OrderStatusPage({ orderId }) {
    const t = useTranslations("commerce.order");
    const tc = useTranslations("commerce");
    const format = useCommerceFormat();
    const { status } = useSession();
    // Status always comes from the server (polled while pending); URL query params are ignored.
    const { data: order, isLoading, error, refetch, isFetching, dataUpdatedAt } = useQuery(commerceQueries.order(status, orderId));

    // Money may have arrived without a webhook: ask the provider after each load, at most SYNC_LIMIT times per mount.
    const queryClient = useQueryClient();
    const sync = useSyncOrder();
    const syncCalls = useRef(0);
    const ownWrite = useRef(0); // dataUpdatedAt of the sync's own cache write: it must not trigger another sync
    const syncable = order?.method === 'gateway' && SYNCABLE.includes(order.status);
    useEffect(() => {
        if (!syncable || sync.isPending || dataUpdatedAt === ownWrite.current || syncCalls.current >= SYNC_LIMIT) return;
        syncCalls.current += 1;
        sync.mutate(orderId, {
            onSuccess: (fresh) => {
                if (!fresh) return;
                queryClient.setQueryData(commerceKeys.order(orderId), fresh);
                ownWrite.current = queryClient.getQueryState(commerceKeys.order(orderId))?.dataUpdatedAt ?? 0;
            },
        });
    }, [syncable, dataUpdatedAt]); // eslint-disable-line react-hooks/exhaustive-deps -- runs per poll, not per mutation state

    const loading = isLoading || status === 'loading';
    const state = order ? STATE[order.status] : null;
    const statusMeta = order ? {
        label: ORDER_STATUS[order.status] ? tc(`status.${order.status}`) : humanize(order.status),
        variant: ORDER_STATUS[order.status]?.variant ?? 'muted',
    } : null;
    const courseId = order?.course?.id;
    const courseImage = imageSource(order?.course?.image);

    const amount = order
        ? order.method === 'points' ? format.points(order.points) : format.money(order.amountMinor, order.currency)
        : null;

    return (
        <div className="mx-auto flex w-full max-w-2xl flex-col gap-6 px-4 pt-6 pb-10 sm:px-6 lg:pt-10">
            <div>
                <Button asChild variant="ghost" size="sm" className="-ml-2">
                    <Link href="/orders"><LuArrowLeft aria-hidden="true" />{t("allOrders")}</Link>
                </Button>
            </div>

            {loading ? (
                <OrderSkeleton />
            ) : error ? (
                <ErrorReload
                    data={error}
                    refetch={() => refetch()}
                    title={error?.status === 404 ? t("notFound") : t("loadFailed")}
                />
            ) : !order ? (
                <ErrorReload data={{ status: 404, message: t("notFoundMessage") }} title={t("notFound")} />
            ) : (
                <article className="flex flex-col gap-5 rounded-lg border bg-card p-5 sm:p-6" aria-labelledby="order-status-title">
                    <div role="status" aria-live="polite" className="flex items-start gap-3">
                        <span className={cn("flex size-10 shrink-0 items-center justify-center rounded-md", TONE[state?.tone || 'muted'])}>
                            {state ? <state.Icon className="size-5" aria-hidden="true" /> : <LuReceipt className="size-5" aria-hidden="true" />}
                        </span>
                        <div className="min-w-0 space-y-1">
                            <h1 id="order-status-title" className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
                                {state ? t(`state.${order.status}.title`) : t("fallbackTitle", { status: statusMeta.label.toLowerCase() })}
                            </h1>
                            <p className="text-sm text-muted-foreground">
                                {order.status === 'completed' && order.accessGranted === false
                                    ? t("accessPending")
                                    : state && t(`state.${order.status}.text`)}
                            </p>
                            {order.status === 'pending' && (
                                <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                                    <LuLoaderCircle className={cn("size-3.5", isFetching && "animate-spin")} aria-hidden="true" />
                                    {t("checking")}
                                </p>
                            )}
                            {order.failureReason && order.status !== 'completed' && (
                                <p className="text-sm text-muted-foreground">{t("reason", { reason: FAILURE_REASONS.includes(order.failureReason) ? t(`failure.${order.failureReason}`) : humanize(order.failureReason) })}</p>
                            )}
                        </div>
                    </div>

                    <div className="flex items-center gap-3 rounded-md border p-3">
                        {courseImage ? (
                            <ImageWithFallback src={courseImage} width={85} height={48} className="aspect-video h-12 w-auto shrink-0 rounded-md border bg-muted object-cover" />
                        ) : (
                            <span className="flex size-12 shrink-0 items-center justify-center rounded-md border bg-muted text-muted-foreground">
                                <LuReceipt className="size-5" aria-hidden="true" />
                            </span>
                        )}
                        <div className="min-w-0">
                            <p className="text-xs text-muted-foreground">{t("course")}</p>
                            {courseId ? (
                                <Link href={`/course/${courseId}`} className="block truncate font-medium hover:text-primary-ink hover:underline hover:underline-offset-4">
                                    {order.course?.title || t("courseFallback")}
                                </Link>
                            ) : (
                                <p className="truncate font-medium">{order.course?.title || t("courseFallback")}</p>
                            )}
                        </div>
                    </div>

                    <dl className="divide-y rounded-md border">
                        <div className="flex items-center justify-between gap-4 px-4 py-2.5">
                            <dt className="text-sm text-muted-foreground">{t("detail.status")}</dt>
                            <dd><Badge variant={statusMeta.variant}>{statusMeta.label}</Badge></dd>
                        </div>
                        <Detail label={t("detail.method")} value={ORDER_METHODS.includes(order.method) ? tc(`method.${order.method}`) : humanize(order.method)} />
                        <Detail label={t("detail.amount")} value={amount} mono />
                        <Detail label={t("detail.ordered")} value={format.date(order.createdAt, { time: true })} mono />
                        <Detail label={t("detail.paid")} value={format.date(order.paidAt, { time: true })} mono />
                        <Detail label={t("detail.failed")} value={format.date(order.failedAt, { time: true })} mono />
                        <Detail label={t("detail.cancelled")} value={format.date(order.cancelledAt, { time: true })} mono />
                        <Detail label={t("detail.refunded")} value={format.date(order.refundedAt, { time: true })} mono />
                        {order.status === 'pending' && (
                            <Detail label={t("detail.expires")} value={format.date(order.expiresAt, { time: true })} mono />
                        )}
                        <Detail label={t("detail.orderId")} value={<span className="font-mono text-xs">{order.id}</span>} mono />
                    </dl>

                    <div className="flex flex-wrap items-center gap-2">
                        {order.status === 'pending' && isSafeCheckoutUrl(order.checkoutUrl) && (
                            <Button type="button" onClick={() => window.location.assign(order.checkoutUrl)}>
                                <LuCreditCard aria-hidden="true" />
                                {t("continueToPayment")}
                                <LuExternalLink aria-hidden="true" />
                            </Button>
                        )}
                        {order.status === 'completed' && courseId && (
                            <>
                                <StartLearningButton courseId={courseId} />
                                <Button asChild variant="outline">
                                    <Link href={`/course/${courseId}`}>{t("viewCourse")}</Link>
                                </Button>
                            </>
                        )}
                        {['failed', 'cancelled', 'expired'].includes(order.status) && courseId && (
                            <Button asChild>
                                <Link href={`/course/${courseId}`}><LuRotateCcw aria-hidden="true" />{t("tryAgain")}</Link>
                            </Button>
                        )}
                        {order.status === 'refunded' && courseId && (
                            <Button asChild variant="outline">
                                <Link href={`/course/${courseId}`}>{t("viewCourse")}</Link>
                            </Button>
                        )}
                        <Button asChild variant="ghost">
                            <Link href="/orders">{t("allOrders")}</Link>
                        </Button>
                    </div>
                </article>
            )}
        </div>
    );
}

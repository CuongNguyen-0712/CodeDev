'use client'

import { useEffect, useRef, useState } from "react";
import { useRouter } from "@/i18n/navigation";
import { useSession } from "next-auth/react";
import { useTranslations } from "next-intl";
import { useQuery } from "@tanstack/react-query";
import QRCode from "qrcode";

import { commerceQueries } from "@/queries/premium.query";
import { errorCode } from "@/clients/premium.client";
import { newIdempotencyKey, useCheckout } from "@/mutations/premium.mutation";

import { Button } from "@/components/shadcn/button";

import { LuExternalLink, LuLoaderCircle, LuQrCode } from "react-icons/lu";

import { SYNC_STATUSES, useOrderSync } from "../useOrderSync";
import { isSafeCheckoutUrl } from "../format";
import { useCommerceFormat } from "../useCommerceFormat";
import { CancelOrderButton } from "../cancelOrderButton";

const MOCK_PREFIX = '/checkout/mock/';

// Milliseconds left until `expiresAt` on the client clock, derived at render so a fresh QR never reads as expired;
// null when there is no usable expiry. The interval only forces a re-render each second.
function useRemaining(expiresAt) {
    const end = expiresAt == null ? NaN : new Date(expiresAt).getTime();
    const valid = Number.isFinite(end);
    const [, setTick] = useState(0);
    useEffect(() => {
        if (!valid) return;
        const id = setInterval(() => setTick((n) => n + 1), 1000);
        return () => clearInterval(id);
    }, [valid]);
    return valid ? Math.max(0, end - Date.now()) : null; // eslint-disable-line react-hooks/purity -- the clock is the input
}

const clock = (ms) => {
    const total = Math.ceil(ms / 1000);
    return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
};

function Row({ label, children }) {
    return (
        <div className="flex items-start justify-between gap-4 px-4 py-2.5">
            <dt className="shrink-0 text-sm text-muted-foreground">{label}</dt>
            <dd className="min-w-0 text-right text-sm font-medium tabular [overflow-wrap:anywhere]">{children}</dd>
        </div>
    );
}

/**
 * Creates the payOS order only on the button, then shows the QR, waits for the bank and opens the order page.
 * `onProblem(error, retry)` reports a failure to the page; `onProblem(null)` clears it.
 */
export function VietqrPanel({ courseId, money, onProblem }) {
    const router = useRouter();
    const t = useTranslations("commerce.checkout");
    const { money: formatMoney } = useCommerceFormat();
    const { status } = useSession();
    const checkout = useCheckout();

    const [result, setResult] = useState(null);
    const [qrImage, setQrImage] = useState(null);
    const [qrAttempt, setQrAttempt] = useState(0);
    const idempotencyKey = useRef(null); // one per user intent; dropped when the server says a new one is needed
    const busy = useRef(false); // a double click lands before the pending state renders

    const create = async () => {
        if (busy.current) return;
        busy.current = true;
        idempotencyKey.current ??= newIdempotencyKey();
        try {
            const res = await checkout.mutateAsync({ courseId, idempotencyKey: idempotencyKey.current, method: 'vietqr' });
            onProblem(null);
            if (res.kind === 'order') return router.push(`/orders/${res.orderId}`);
            if (res.kind === 'redirect' && res.checkoutUrl?.startsWith(MOCK_PREFIX)) return router.push(res.checkoutUrl);
            setResult(res);
        } catch (err) {
            if (['IDEMPOTENCY_CONFLICT', 'PROVIDER_UNAVAILABLE', 'ORDER_CHANGED'].includes(errorCode(err))) idempotencyKey.current = null;
            onProblem(err, create);
        } finally {
            busy.current = false;
        }
    };

    const renew = () => {
        setResult(null);
        idempotencyKey.current = null;
        create();
    };

    // The cancelled order must not be replayed: the next "Tạo mã QR" takes a new key.
    const cancelled = (order) => {
        if (order?.status !== 'cancelled') return router.push(`/orders/${order.id}`); // paid, or flagged for refund
        setResult(null);
        setQrImage(null);
        idempotencyKey.current = null;
    };

    const orderId = result?.orderId;
    const { data: order, dataUpdatedAt } = useQuery(commerceQueries.order(status, orderId));
    useOrderSync(orderId, Boolean(orderId) && order?.method === 'gateway' && SYNC_STATUSES.includes(order.status), dataUpdatedAt, { minIntervalMs: 20000 });
    useEffect(() => {
        if (order?.status === 'completed') router.push(`/orders/${orderId}`);
    }, [order?.status]); // eslint-disable-line react-hooks/exhaustive-deps -- navigate once per status change

    const qrCode = result?.kind === 'qr' ? result.qrCode : null;
    useEffect(() => {
        if (!qrCode) return;
        let live = true;
        QRCode.toDataURL(qrCode, { margin: 1, width: 224 }).then(
            (url) => live && setQrImage({ qrCode, url }),
            () => live && onProblem({ code: 'QR_FAILED', title: t("qrFailedTitle"), message: t("qrFailedMessage") }, () => setQrAttempt((n) => n + 1))
        );
        return () => { live = false; };
    }, [qrCode, qrAttempt]); // eslint-disable-line react-hooks/exhaustive-deps -- onProblem and t are not inputs

    const remaining = useRemaining(result?.kind === 'qr' ? result.expiresAt : null);
    const expired = remaining === 0;
    const amount = formatMoney(result?.amountMinor ?? money.amountMinor, result?.currency ?? money.currency);

    if (!result) {
        return (
            <div className="flex flex-col gap-4">
                <p className="text-sm text-muted-foreground">{t("vietqrIntro")}</p>
                <Button type="button" onClick={create} disabled={checkout.isPending} aria-busy={checkout.isPending} className="w-full">
                    {checkout.isPending ? <LuLoaderCircle className="animate-spin" aria-hidden="true" /> : <LuQrCode aria-hidden="true" />}
                    {checkout.isPending ? t("creating") : t("createQr", { amount })}
                </Button>
            </div>
        );
    }

    const payosUrl = isSafeCheckoutUrl(result.checkoutUrl) ? result.checkoutUrl : null;
    const payosLink = payosUrl && (
        <Button asChild variant="outline" className="w-full sm:w-auto">
            <a href={payosUrl} target="_blank" rel="noopener noreferrer">
                {t("openPayos")}
                <LuExternalLink aria-hidden="true" />
            </a>
        </Button>
    );

    const waiting = (
        <p role="status" className="flex items-center gap-1.5 text-sm text-muted-foreground">
            <LuLoaderCircle className="size-4 animate-spin" aria-hidden="true" />
            {t("waiting")}
        </p>
    );

    if (result.kind !== 'qr') {
        return (
            <div className="flex flex-col items-start gap-4">
                <p className="text-sm font-medium">{t("earlierCode")}</p>
                {waiting}
                <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row">
                    {payosLink}
                    <CancelOrderButton orderId={orderId} onDone={cancelled} className="w-full sm:w-auto" />
                </div>
            </div>
        );
    }

    return (
        <div className="flex flex-col gap-4">
            {expired ? (
                <div className="flex flex-col items-start gap-3">
                    <p role="status" className="text-sm font-medium">{t("expired")}</p>
                    <Button type="button" onClick={renew} disabled={checkout.isPending} aria-busy={checkout.isPending}>
                        {checkout.isPending ? <LuLoaderCircle className="animate-spin" aria-hidden="true" /> : <LuQrCode aria-hidden="true" />}
                        {t("newCode")}
                    </Button>
                </div>
            ) : (
                <>
                    <div className="flex justify-center">
                        {/* White behind the code in dark mode too: scanners need dark modules on a light ground. */}
                        <div className="flex size-56 items-center justify-center rounded-md border bg-white">
                            {qrImage?.qrCode === qrCode && (
                                // eslint-disable-next-line @next/next/no-img-element -- a generated data URL: nothing for next/image to optimize
                                <img src={qrImage.url} alt={t("qrAlt", { amount })} width={224} height={224} className="size-full" />
                            )}
                        </div>
                    </div>
                    <div className="flex flex-col items-center gap-1">
                        {waiting}
                        {remaining !== null && <p className="text-sm font-medium tabular">{t("expiresIn", { time: clock(remaining) })}</p>}
                    </div>
                </>
            )}
            <dl className="divide-y rounded-md border">
                <Row label={t("amount")}>{amount}</Row>
                {result.description && <Row label={t("description")}>{result.description}</Row>}
            </dl>
            {!expired && (
                <div className="flex flex-col gap-2 sm:flex-row">
                    {payosLink}
                    <CancelOrderButton orderId={orderId} onDone={cancelled} className="w-full sm:w-auto" />
                </div>
            )}
        </div>
    );
}

export default VietqrPanel;

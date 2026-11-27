'use client'

import SignInLink from "@/components/auth/signInLink";
import { useId, useRef, useState, useTransition } from "react";
import { Link } from "@/i18n/navigation";
import { useRouter } from "@/i18n/navigation";
import { useSession } from "next-auth/react";
import { useTranslations } from "next-intl";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { commerceQueries } from "@/queries/premium.query";
import { invalidateOwnership, newIdempotencyKey, useCheckout } from "@/mutations/premium.mutation";
import { useCourseRegister } from "@/mutations/course.mutation";
import { errorCode } from "@/clients/premium.client";
import { cn } from "@/lib/utils";

import { Button } from "@/components/shadcn/button";
import { Skeleton } from "@/components/shadcn/skeleton";

import {
    LuArrowRight,
    LuCircleAlert,
    LuCoins,
    LuCreditCard,
    LuInfo,
    LuLoaderCircle,
    LuLogIn,
    LuPlay,
    LuPlus,
    LuQrCode,
    LuRotateCcw,
    LuRotateCw,
    LuX,
} from "react-icons/lu";

import { isPremium, isSafeCheckoutUrl, offersOf } from "./format";
import { useCommerceFormat } from "./useCommerceFormat";
import { OwnershipBadge } from "./ownershipBadge";
import { RedeemDialog } from "./redeemDialog";
import { StartLearningButton } from "./startLearningButton";

// Enrolment statuses that mean "has a learning record to go back to"; labels are commerce.purchase keys.
const ENROLLED_ACTION = {
    enrolled: { label: 'startLearning', Icon: LuPlay }, // i18n-ignore: commerce.purchase key
    in_progress: { label: 'continueLearning', Icon: LuArrowRight }, // i18n-ignore: commerce.purchase key
    paused: { label: 'resumeLearning', Icon: LuArrowRight }, // i18n-ignore: commerce.purchase key
    completed: { label: 'reviewCourse', Icon: LuRotateCcw }, // i18n-ignore: commerce.purchase key
};

function Note({ children, tone = "muted", role = "note" }) {
    return (
        <p
            role={role}
            className={cn(
                "order-1 flex basis-full items-start gap-2 text-sm",
                tone === "warning" ? "text-warning" : "text-muted-foreground"
            )}
        >
            <LuInfo className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <span>{children}</span>
        </p>
    );
}

/**
 * A purchase or enrolment that failed, shown under the buttons until the learner acts on it.
 * It replaced a 4-second toast that disappeared before it could be read and offered no next step.
 */
function PurchaseProblem({ title, message, children, onDismiss }) {
    const t = useTranslations("commerce.purchase");
    return (
        <div role="alert" className="order-1 flex max-w-xl basis-full items-start gap-3 rounded-lg border border-destructive/25 bg-destructive-soft/50 px-3.5 py-3">
            <LuCircleAlert className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden="true" />
            <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-foreground">{title}</p>
                {message && <p className="mt-0.5 text-sm text-muted-foreground">{message}</p>}
                {children && <div className="mt-2.5 flex flex-wrap gap-2">{children}</div>}
            </div>
            {onDismiss && (
                <Button type="button" variant="ghost" size="icon-sm" className="-mt-1 -mr-1.5 text-muted-foreground" onClick={onDismiss} aria-label={t("dismiss")}>
                    <LuX />
                </Button>
            )}
        </div>
    );
}

// What went wrong, in the learner's words, by the server's error code (the action is chosen at render).
function describeProblem(err, kind, t, errorMessage) {
    const code = errorCode(err);
    if (code === 'ALREADY_OWNED') return { code, title: t('alreadyOwnedTitle'), message: t('alreadyOwnedMessage') };
    if (code === 'OFFER_UNAVAILABLE' || code === 'COURSE_UNAVAILABLE') return { code, title: t('priceChangedTitle'), message: errorMessage(err) };
    if (code === 'IDEMPOTENCY_CONFLICT') return { code, title: t('openCheckoutTitle'), message: t('openCheckoutMessage') };
    if (code === 'PROVIDER_UNAVAILABLE') return { code, title: t('providerTitle'), message: t('providerMessage') };
    if (err?.status === 429) return { code: 'RATE_LIMITED', title: t('rateLimitedTitle'), message: t('rateLimitedMessage') };
    return kind === 'enrol'
        ? { code, title: t('enrolFailedTitle'), message: errorMessage(err, t('enrolFailedFallback')) }
        : { code, title: t('checkoutFailedTitle'), message: errorMessage(err, t('checkoutFailedFallback')) };
}

/**
 * The right call to action for one course, decided only from server data:
 * guest -> sign in; free -> enroll / continue; premium owned -> start / continue;
 * premium not owned -> buy (gateway checkout) and / or redeem with points.
 * While ownership is unknown (loading or failed) nothing that implies ownership is shown.
 *
 * @param course     course details response (courseQueries.details) or undefined while loading
 * @param isLoading  details query loading
 * @param error      details query error
 * @param onRetry    refetch for the details query
 */
export function PurchaseActions({ courseId, course, isLoading = false, error = null, onRetry, className }) {
    const router = useRouter();
    const queryClient = useQueryClient();
    const t = useTranslations("commerce.purchase");
    const { t: tc, money: formatMoney, points: formatPoints, errorMessage } = useCommerceFormat();
    const { status: authStatus } = useSession();

    const priceId = useId();
    const [redeemOpen, setRedeemOpen] = useState(false);
    const [checkoutNote, setCheckoutNote] = useState(null);
    const [problem, setProblem] = useState(null);
    const [isNavigating, startTransition] = useTransition();
    const checkoutKeys = useRef({}); // one idempotency key per payment method

    const register = useCourseRegister();
    const checkout = useCheckout();

    const premium = isPremium(course);
    const ownedFromDetails = typeof course?.owned === 'boolean' ? course.owned : null;

    // Fallback when the details response carries no ownership (e.g. fetched before sign-in).
    const entitlements = useQuery({
        ...commerceQueries.entitlements(authStatus),
        enabled: authStatus === 'authenticated' && premium && ownedFromDetails === null,
    });

    if (authStatus === 'loading') {
        return <Skeleton className={cn("h-9 w-44", className)} role="status" aria-label={t("loadingActions")} />;
    }

    if (authStatus !== 'authenticated') {
        return (
            <div className={cn("flex flex-wrap items-center gap-2", className)}>
                <Button asChild>
                    <SignInLink>
                        <LuLogIn aria-hidden="true" />
                        {t("signIn")}
                    </SignInLink>
                </Button>
            </div>
        );
    }

    if (isLoading || (!course && !error)) {
        return <Skeleton className={cn("h-9 w-44", className)} role="status" aria-label={t("loadingActions")} />;
    }

    if (error || !course) {
        return (
            <div className={cn("flex w-full max-w-xl flex-wrap", className)}>
                <PurchaseProblem title={t("loadFailedTitle")} message={t("loadFailedMessage")}>
                    {onRetry && (
                        <Button type="button" variant="outline" size="sm" onClick={() => onRetry()}>
                            <LuRotateCw aria-hidden="true" />
                            {t("tryAgain")}
                        </Button>
                    )}
                </PurchaseProblem>
            </div>
        );
    }

    let owned = ownedFromDetails;
    if (premium && owned === null) {
        if (entitlements.isLoading) {
            return <Skeleton className={cn("h-9 w-44", className)} aria-label={t("checkingAccess")} />;
        }
        if (!entitlements.isSuccess) {
            return (
                <div className={cn("flex w-full max-w-xl flex-wrap", className)}>
                    <PurchaseProblem title={t("accessFailedTitle")} message={t("accessFailedMessage")}>
                        <Button type="button" variant="outline" size="sm" onClick={() => entitlements.refetch()}>
                            <LuRotateCw aria-hidden="true" />
                            {t("checkAgain")}
                        </Button>
                    </PurchaseProblem>
                </div>
            );
        }
        owned = (entitlements.data?.courseIds || []).map(String).includes(String(courseId));
    }

    const enrolment = ENROLLED_ACTION[course.status] || null;
    const listed = !course.publish_status || course.publish_status === 'published';
    const busy = register.isPending || isNavigating;

    const openLearning = () => startTransition(() => router.push(`/learning/${courseId}`));

    const enrolFree = async () => {
        if (busy) return;
        setProblem(null);
        try {
            await register.mutateAsync(courseId);
            openLearning();
        } catch (err) {
            setProblem({ ...describeProblem(err, 'enrol', t, errorMessage), retry: 'enrol' });
        }
    };

    const startCheckout = async (method) => {
        if (checkout.isPending) return;
        setCheckoutNote(null);
        setProblem(null);
        // One key per purchase intent; a retry after a network error replays the same order.
        if (!checkoutKeys.current[method]) checkoutKeys.current[method] = newIdempotencyKey();
        try {
            const result = await checkout.mutateAsync({ courseId, idempotencyKey: checkoutKeys.current[method], method });
            if (!isSafeCheckoutUrl(result?.checkoutUrl)) {
                if (result?.orderId) {
                    router.push(`/orders/${result.orderId}`);
                    return;
                }
                throw new Error(tc('errors.paymentPageFailed'));
            }
            window.location.assign(result.checkoutUrl);
        } catch (err) {
            const code = errorCode(err);
            if (code === 'IDEMPOTENCY_CONFLICT' || code === 'PROVIDER_UNAVAILABLE') checkoutKeys.current[method] = null;
            if (code === 'ALREADY_OWNED' || code === 'OFFER_UNAVAILABLE' || code === 'COURSE_UNAVAILABLE') {
                invalidateOwnership(queryClient, courseId);
            }
            if (code === 'PAYMENTS_DISABLED') {
                setCheckoutNote(errorMessage(err));
                return;
            }
            setProblem({ ...describeProblem(err, 'checkout', t, errorMessage), retry: 'checkout', method });
        }
    };

    // The next step for the problem on screen: open what is owned, refresh a changed price, or try again.
    const problemPanel = problem && (
        <PurchaseProblem title={problem.title} message={problem.message} onDismiss={() => setProblem(null)}>
            {problem.code === 'ALREADY_OWNED' ? (
                <Button type="button" size="sm" onClick={openLearning}>
                    <LuPlay aria-hidden="true" />
                    {t("startLearning")}
                </Button>
            ) : problem.code === 'OFFER_UNAVAILABLE' || problem.code === 'COURSE_UNAVAILABLE' ? (
                <Button type="button" variant="outline" size="sm" onClick={() => { setProblem(null); onRetry?.(); }}>
                    <LuRotateCw aria-hidden="true" />
                    {t("refreshPrice")}
                </Button>
            ) : problem.code === 'IDEMPOTENCY_CONFLICT' ? (
                <Button asChild variant="outline" size="sm">
                    <Link href="/orders">{t("viewOrders")}</Link>
                </Button>
            ) : problem.code === 'RATE_LIMITED' ? null : (
                <Button type="button" variant="outline" size="sm" onClick={problem.retry === 'enrol' ? enrolFree : () => startCheckout(problem.method)}>
                    <LuRotateCw aria-hidden="true" />
                    {t("tryAgain")}
                </Button>
            )}
        </PurchaseProblem>
    );

    const { money: offeredMoney, points } = offersOf(course);
    // Offers without `methods` (older responses) mean the one default method; an empty list means no money payment.
    const methods = offeredMoney ? (Array.isArray(offeredMoney.methods) ? offeredMoney.methods : ['vietqr']) : [];
    const money = methods.length ? offeredMoney : null;
    const pendingMethod = checkout.isPending ? checkout.variables?.method : null;

    // Kept mounted across the owned / not-owned switch so the redemption result stays visible
    // after the details query refetches with `owned: true`.
    const redeemDialog = points ? (
        <RedeemDialog
            open={redeemOpen}
            onOpenChange={setRedeemOpen}
            courseId={courseId}
            courseTitle={course.title}
            points={points}
        />
    ) : null;

    // One stable tree: the dialog keeps its place (and state) whichever branch renders.
    const wrap = (body) => (
        // `contents`: the buttons join the header row next to "Copy link"; notes and problems (order-1)
        // drop to their own line under it.
        <div className={cn("contents", className)}>
            {body}
            {problemPanel}
            {redeemDialog}
        </div>
    );

    // Free course (or premium course the learner owns): enrol / continue.
    if (!premium || owned) {
        return wrap(
            <>
                {premium && owned && <OwnershipBadge />}
                {enrolment ? (
                    <Button type="button" onClick={openLearning} disabled={busy} className="min-w-40">
                        {busy ? <LuLoaderCircle className="animate-spin" aria-hidden="true" /> : <enrolment.Icon aria-hidden="true" />}
                        {t(enrolment.label)}
                    </Button>
                ) : premium ? (
                    <StartLearningButton courseId={courseId} className="min-w-40" />
                ) : (
                    <Button type="button" onClick={enrolFree} disabled={busy} className="min-w-40">
                        {busy ? <LuLoaderCircle className="animate-spin" aria-hidden="true" /> : <LuPlus aria-hidden="true" />}
                        {register.isPending ? t('enrolling') : t('enrollFree')}
                    </Button>
                )}
                {premium && owned && !listed && (
                    <Note>{t("noLongerListed")}</Note>
                )}
            </>
        );
    }

    // Premium, not owned.
    if (!listed) {
        return wrap(<Note>{t("notForPurchase")}</Note>);
    }

    if (!money && !points) {
        return wrap(<Note>{t("notOnSale")}</Note>);
    }

    return wrap(
        <>
            {money && (
                <>
                    {methods.length > 1 && (
                        <span id={priceId} className="self-center text-sm font-medium tabular">{formatMoney(money.amountMinor, money.currency)}</span>
                    )}
                    {methods.map((method) => (
                        <Button
                            key={method}
                            type="button"
                            onClick={() => startCheckout(method)}
                            disabled={checkout.isPending || Boolean(checkoutNote)}
                            aria-busy={pendingMethod === method}
                            aria-describedby={methods.length > 1 ? priceId : undefined}
                            className="min-w-40"
                        >
                            {pendingMethod === method
                                ? <LuLoaderCircle className="animate-spin" aria-hidden="true" />
                                : method === 'card' ? <LuCreditCard aria-hidden="true" /> : <LuQrCode aria-hidden="true" />}
                            {pendingMethod === method
                                ? t('openingCheckout')
                                : methods.length > 1
                                    ? t(`payBy.${method}`)
                                    : t('buy', { price: formatMoney(money.amountMinor, money.currency) })}
                        </Button>
                    ))}
                </>
            )}
            {points && (
                <Button
                    type="button"
                    variant={money ? 'outline' : 'default'}
                    onClick={() => setRedeemOpen(true)}
                    className={money ? undefined : 'min-w-40'}
                >
                    <LuCoins aria-hidden="true" />
                    {t("redeem", { points: formatPoints(points) })}
                </Button>
            )}
            <div aria-live="polite" className="order-1 basis-full empty:hidden">
                {checkoutNote && <Note tone="warning" role="status">{checkoutNote}</Note>}
            </div>
        </>
    );
}

export default PurchaseActions;

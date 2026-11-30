'use client'

import SignInLink from "@/components/auth/signInLink";
import { useId, useState, useTransition } from "react";
import { Link } from "@/i18n/navigation";
import { useRouter } from "@/i18n/navigation";
import { useSession } from "next-auth/react";
import { useTranslations } from "next-intl";
import { useQuery } from "@tanstack/react-query";

import { commerceQueries } from "@/queries/premium.query";
import { useCourseRegister } from "@/mutations/course.mutation";
import { errorCode } from "@/clients/premium.client";
import { cn } from "@/lib/utils";

import { Button } from "@/components/shadcn/button";
import { Skeleton } from "@/components/shadcn/skeleton";

import {
    LuArrowRight,
    LuCoins,
    LuCreditCard,
    LuInfo,
    LuLoaderCircle,
    LuLogIn,
    LuPlay,
    LuPlus,
    LuRotateCcw,
} from "react-icons/lu";

import { isPremium, offersOf } from "./format";
import { useCommerceFormat } from "./useCommerceFormat";
import { OwnershipBadge } from "./ownershipBadge";
import { RedeemDialog } from "./redeemDialog";
import { StartLearningButton } from "./startLearningButton";
import { PurchaseProblem, actionFor } from "./purchaseProblem";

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

// What went wrong, in the learner's words, by the server's error code (the action is chosen at render).
export function describeProblem(err, kind, t, errorMessage) {
    const code = errorCode(err);
    if (code === 'ALREADY_OWNED') return { code, title: t('alreadyOwnedTitle'), message: t('alreadyOwnedMessage') };
    if (code === 'OFFER_UNAVAILABLE' || code === 'COURSE_UNAVAILABLE' || code === 'ORDER_CHANGED') return { code, title: t('priceChangedTitle'), message: errorMessage(err) };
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
    const t = useTranslations("commerce.purchase");
    const { points: formatPoints, errorMessage } = useCommerceFormat();
    const { status: authStatus } = useSession();

    const [redeemOpen, setRedeemOpen] = useState(false);
    const [problem, setProblem] = useState(null);
    const anchorId = useId(); // the next control after a problem clears, so focus does not drop to <body>
    const [isNavigating, startTransition] = useTransition();

    const register = useCourseRegister();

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
            <div className={cn("flex w-full flex-wrap", className)}>
                <PurchaseProblem
                    problemKey={error}
                    problem={{ code: 'LOAD_FAILED', title: t("loadFailedTitle"), message: t("loadFailedMessage") }}
                    action={onRetry ? { label: t("tryAgain"), onClick: () => onRetry() } : null}
                />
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
                <div className={cn("flex w-full flex-wrap", className)}>
                    <PurchaseProblem
                        problemKey={entitlements.errorUpdatedAt}
                        problem={{ code: 'ACCESS_FAILED', title: t("accessFailedTitle"), message: t("accessFailedMessage") }}
                        action={{ label: t("checkAgain"), onClick: () => entitlements.refetch() }}
                    />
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
            setProblem(describeProblem(err, 'enrol', t, errorMessage));
        }
    };

    // The next step for the problem on screen: open what is owned, refresh a changed price, or try again.
    const clearProblem = () => {
        setProblem(null);
        setTimeout(() => document.getElementById(anchorId)?.focus());
    };

    const problemPanel = problem && (
        <PurchaseProblem
            problem={problem}
            problemKey={problem}
            action={actionFor(problem.code, {
                openLearning,
                refresh: () => { clearProblem(); onRetry?.(); },
                viewOrders: () => router.push('/orders'),
                retry: enrolFree,
            }, t)}
            onDismiss={clearProblem}
        />
    );

    const { money: offeredMoney, points } = offersOf(course);
    // Offers without `methods` (older responses) mean the one default method; an empty list means no money payment.
    const methods = offeredMoney ? (Array.isArray(offeredMoney.methods) ? offeredMoney.methods : ['vietqr']) : [];
    const money = methods.length ? offeredMoney : null;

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
                {/* Details already confirmed ownership: the header's tag row shows it. */}
                {premium && owned && ownedFromDetails !== true && <OwnershipBadge />}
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
                <Button asChild className="min-w-40">
                    <Link id={anchorId} href={`/checkout/${courseId}`}>
                        <LuCreditCard aria-hidden="true" />
                        {t("pay")}
                    </Link>
                </Button>
            )}
            {points && (
                <Button
                    type="button"
                    variant={money ? 'outline' : 'default'}
                    onClick={() => setRedeemOpen(true)}
                    id={money ? undefined : anchorId}
                    className={money ? undefined : 'min-w-40'}
                >
                    <LuCoins aria-hidden="true" />
                    {t("redeem", { points: formatPoints(points) })}
                </Button>
            )}
        </>
    );
}

export default PurchaseActions;

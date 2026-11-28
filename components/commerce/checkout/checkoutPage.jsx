'use client'

import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { Link, useRouter } from "@/i18n/navigation";
import { useSession } from "next-auth/react";
import { useTranslations } from "next-intl";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { commerceQueries } from "@/queries/premium.query";
import { errorCode } from "@/clients/premium.client";
import { invalidateOwnership } from "@/mutations/premium.mutation";
import { useCourseDetails } from "@/hooks/useCourseDetails";
import { imageSource } from "@/lib/media/imageSource";

import { ErrorReload } from "@/components/ui/error";
import { ImageWithFallback } from "@/components/ui/imageWithFallback";
import { ChoiceRadioGroup } from "@/components/onboarding/choiceFields";

import { Button } from "@/components/shadcn/button";
import { Skeleton } from "@/components/shadcn/skeleton";

import { LuArrowLeft, LuInfo, LuReceipt } from "react-icons/lu";

import { isPremium, offersOf } from "../format";
import { useCommerceFormat } from "../useCommerceFormat";
import { PurchaseProblem, actionFor } from "../purchaseProblem";
import { describeProblem } from "../purchaseActions";
import { CardPanel } from "./cardPanel";
import { VietqrPanel } from "./vietqrPanel";

const PANELS = { vietqr: VietqrPanel, card: CardPanel };

function Note({ children }) {
    return (
        <p role="note" className="flex items-start gap-2 text-sm text-muted-foreground">
            <LuInfo className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <span>{children}</span>
        </p>
    );
}

function CheckoutSkeleton() {
    const t = useTranslations("commerce.checkout");
    return (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]" role="status" aria-label={t("loadingCheckout")}>
            <Skeleton className="h-24 w-full lg:order-2" />
            <Skeleton className="h-64 w-full lg:order-1" />
        </div>
    );
}

/**
 * The checkout of one premium course. Nothing is created by opening the page or choosing a method:
 * only the panel's own confirm button calls the API. A panel reports failures through
 * `onProblem(error, retry)` (and `onProblem(null)` to clear them).
 */
export default function CheckoutPage({ courseId }) {
    const router = useRouter();
    const t = useTranslations("commerce.checkout");
    const tp = useTranslations("commerce.purchase");
    const { money: formatMoney, errorMessage } = useCommerceFormat();
    const { status } = useSession();
    const searchParams = useSearchParams();
    const { data: course, isLoading, error, refetch, viewerPending } = useCourseDetails(courseId);

    const queryClient = useQueryClient();
    const [chosen, setChosen] = useState(() => searchParams.get('method')); // the order page links ?method=card to resume a card payment
    const [problem, setProblem] = useState(null);
    const [disabled, setDisabled] = useState(false); // the server answered PAYMENTS_DISABLED

    // Mirrors PurchaseActions: ownership from the details, else from the entitlements list.
    const ownedFromDetails = typeof course?.owned === 'boolean' ? course.owned : null;
    const entitlements = useQuery({
        ...commerceQueries.entitlements(status),
        enabled: status === 'authenticated' && Boolean(course) && !viewerPending && ownedFromDetails === null,
    });

    const back = (
        <Button asChild variant="ghost" size="sm" className="-ml-2">
            <Link href={`/course/${courseId}`}><LuArrowLeft aria-hidden="true" />{t("backToCourse")}</Link>
        </Button>
    );

    let body;
    if (isLoading || status === 'loading' || viewerPending || (!course && !error) || (ownedFromDetails === null && entitlements.isLoading)) {
        body = <CheckoutSkeleton />;
    } else if (error || !course) {
        body = <ErrorReload data={error} refetch={() => refetch()} title={t("loadFailed")} />;
    } else {
        const owned = ownedFromDetails ?? (entitlements.data?.courseIds || []).map(String).includes(String(courseId));
        const { money: offered } = offersOf(course);
        // Offers without `methods` (older responses) mean the one default method; an empty list means no money payment.
        const methods = offered ? (Array.isArray(offered.methods) ? offered.methods : ['vietqr']) : [];
        const money = methods.length ? offered : null;
        const listed = !course.publish_status || course.publish_status === 'published';
        const method = methods.includes(chosen) ? chosen : methods[0];
        const Panel = PANELS[method];

        const choose = (value) => {
            setChosen(value);
            setProblem(null);
        };
        const onProblem = (err, retry) => {
            if (!err) return setProblem(null);
            if (errorCode(err) === 'ALREADY_OWNED') invalidateOwnership(queryClient, courseId);
            if (errorCode(err) === 'PAYMENTS_DISABLED') {
                setProblem(null);
                return setDisabled(true);
            }
            // A panel may hand over a ready-made problem ({ code, title, message }) instead of an API error.
            setProblem({ ...(err.title ? err : describeProblem(err, 'checkout', tp, errorMessage)), retry });
        };
        const retry = () => {
            const again = problem.retry;
            setProblem(null);
            again?.();
        };

        const form = owned ? (
            <div className="flex flex-col items-start gap-3">
                <Note>{tp("alreadyOwnedMessage")}</Note>
                <Button asChild><Link href={`/learning/${courseId}`}>{tp("openCourse")}</Link></Button>
            </div>
        ) : !listed ? (
            <Note>{tp("notForPurchase")}</Note>
        ) : !isPremium(course) ? (
            <div className="flex flex-col items-start gap-3">
                <Note>{t("notForSale")}</Note>
                <Button asChild variant="outline"><Link href={`/course/${courseId}`}>{t("backToCourse")}</Link></Button>
            </div>
        ) : !money ? (
            <Note>{t("notOpen")}</Note>
        ) : (
            <>
                {problem && (
                    <div className="flex flex-wrap">
                        <PurchaseProblem
                            problem={problem}
                            problemKey={problem}
                            action={actionFor(problem.code, {
                                openLearning: () => router.push(`/learning/${courseId}`),
                                refresh: () => { setProblem(null); refetch(); },
                                viewOrders: () => router.push('/orders'),
                                retry,
                            }, tp)}
                            onDismiss={() => setProblem(null)}
                        />
                    </div>
                )}
                {methods.length > 1 && (
                    <ChoiceRadioGroup
                        idPrefix="checkout-method"
                        label={t("methodLegend")}
                        columns={2}
                        value={method}
                        onChange={choose}
                        options={methods.filter((m) => PANELS[m]).map((m) => ({ value: m, label: t(m), description: t(`${m}Hint`) }))}
                    />
                )}
                {disabled ? <Note>{t("notOpen")}</Note> : Panel && <Panel courseId={courseId} course={course} money={money} onProblem={onProblem} />}
            </>
        );

        const cover = imageSource(course.image);
        body = (
            <div className="mx-auto grid w-full max-w-xl gap-6 lg:max-w-none lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start">
                <aside aria-labelledby="checkout-summary-title" className="flex flex-col gap-4 rounded-lg border bg-card p-4 sm:p-5 lg:order-2">
                    <h2 id="checkout-summary-title" className="text-sm font-medium text-muted-foreground">{t("summary")}</h2>
                    <div className="flex items-center gap-3">
                        {cover ? (
                            <ImageWithFallback src={cover} width={85} height={48} className="aspect-video h-12 w-auto shrink-0 rounded-md border bg-muted object-cover" />
                        ) : (
                            <span className="flex size-12 shrink-0 items-center justify-center rounded-md border bg-muted text-muted-foreground">
                                <LuReceipt className="size-5" aria-hidden="true" />
                            </span>
                        )}
                        <p className="min-w-0 font-medium [overflow-wrap:anywhere]">{course.title}</p>
                    </div>
                    {money && (
                        <div className="flex items-center justify-between gap-4 border-t pt-3">
                            <span className="text-sm text-muted-foreground">{t("total")}</span>
                            <span className="text-lg font-semibold tabular">{formatMoney(money.amountMinor, money.currency)}</span>
                        </div>
                    )}
                </aside>
                <section aria-labelledby="checkout-method-title" className="flex flex-col gap-5 rounded-lg border bg-card p-4 sm:p-6 lg:order-1">
                    <h2 id="checkout-method-title" className="sr-only">{t("methodLegend")}</h2>
                    {form}
                </section>
            </div>
        );
    }

    return (
        <div className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-4 pt-6 pb-10 sm:px-6 lg:pt-10">
            <div className="flex flex-col gap-2">
                {back}
                <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">{t("title")}</h1>
            </div>
            {body}
        </div>
    );
}

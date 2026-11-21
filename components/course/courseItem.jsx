import { useState, useTransition } from "react";
import { preload } from "react-dom";
import { useTranslations } from "next-intl";

import { Link } from "@/i18n/navigation";
import { useQuery } from "@tanstack/react-query";

import { useRouterActions } from "@/router/useRouterActions";
import { useApp } from "@/contexts/appContext";
import { useSession } from "next-auth/react";
import { useCourseRegister } from "@/mutations/course.mutation";
import { commerceQueries } from "@/queries/premium.query";
import { userQueries } from "@/queries/user.query";
import { courseFit, levelOverride, recommendedLevel } from "@/lib/levels";
import { coverSrcSet, fitCover } from "@/lib/coverFit";
import { CARD_COVER_SIZES, LEVEL_ICON, formatDuration, levelLabel } from "./courseMeta";

import { Badge } from "@/components/shadcn/badge";
import { Button } from "@/components/shadcn/button";

import { PriceTag } from "@/components/commerce/priceTag";
import { OwnershipBadge } from "@/components/commerce/ownershipBadge";
import { isPremium } from "@/components/commerce/format";
import { useCommerceFormat } from "@/components/commerce/useCommerceFormat";

import {
    LuArrowRight,
    LuCrown,
    LuLoaderCircle,
    LuPlus,
    LuSignalLow,
    LuStar,
} from "react-icons/lu";

export const CourseItem = ({ item, priority = false }) => {
    const t = useTranslations("course.card");
    const tCatalog = useTranslations("catalog");
    const { errorMessage } = useCommerceFormat();
    const tRatings = useTranslations("course.ratings");
    // A first-row cover is the catalog's largest paint: fetched from the <head>, not when the parser
    // reaches it deep in a 200 KB page.
    if (priority && item.image) {
        preload(item.image, { as: "image", fetchPriority: "high", imageSrcSet: coverSrcSet(item.image), imageSizes: CARD_COVER_SIZES });
    }

    const levelText = levelLabel(tCatalog, LEVEL_ICON[item.level] ? item.level : 'beginner');
    const LevelIcon = LEVEL_ICON[item.level] || LuSignalLow;
    const premium = isPremium(item);
    const rating = Number(item.rating || 0);

    const { status } = useSession();
    // Level suggestion only (never blocks access): the learner's level comes from the cached `me` query.
    const { data: me } = useQuery(userQueries.me(status));
    const recommended = recommendedLevel(item.level, levelOverride(item));
    const estimatedExp = Number(item.estimated_exp) || 0;
    const fit = me ? courseFit(me.level, item.level, levelOverride(item)) : null;

    const [dataRegistered, setDataRegistered] = useState([]);
    const [isNavigating, startTransition] = useTransition();

    const { showAlert: alert } = useApp();
    const { navigate } = useRouterActions();

    const registerMutation = useCourseRegister();

    // Ownership is shown only once the entitlements query has succeeded (never while loading / failed).
    const entitlements = useQuery({
        ...commerceQueries.entitlements(status),
        enabled: status === 'authenticated' && premium,
    });
    const isOwned = premium && entitlements.isSuccess
        && (entitlements.data?.courseIds || []).map(String).includes(String(item.id));

    const isEnrolled = dataRegistered.includes(item.id) || Boolean(item?.is_registered);
    const isBusy = registerMutation.isPending || isNavigating;

    // Premium courses the learner does not (yet) own are bought or redeemed on the details page.
    const canEnrollHere = !premium || isOwned;

    const handleSubmit = async (id) => {
        if (!id) return;

        if (!canEnrollHere) {
            startTransition(() => {
                navigate({ path: `/course/${id}` });
            });
            return;
        }

        if (isEnrolled) {
            startTransition(() => {
                navigate({ path: `/learning/${id}` });
            });
            return;
        }

        try {
            await registerMutation.mutateAsync(id);

            setDataRegistered((prev) => [...prev, id]);
            alert(201, t('registered'), () => navigate({ path: `/learning/${id}` }));
        }
        catch (error) {
            alert(error.status || 500, errorMessage(error, t('registerError')));
        }
    };

    const stats = [
        { key: 'modules', label: t('modules'), value: item.modules || 0 },
        { key: 'lessons', label: t('lessons'), value: item.lessons || 0 },
        { key: 'duration', label: t('duration'), value: formatDuration(tCatalog, item.duration) },
    ];

    return (
        <article className="group/course flex h-full flex-col overflow-hidden rounded-lg border border-border bg-card text-card-foreground transition-[border-color,box-shadow,translate] duration-(--duration-fast) ease-spring hover:border-primary/50 hover:shadow-sm motion-safe:hover:-translate-y-0.5">
            {item.image && (
                // Decorative duplicate of the title link below, so it stays out of the tab order and screen readers.
                <Link href={`/course/${item.id}`} tabIndex={-1} aria-hidden="true" className="block aspect-video overflow-hidden border-b bg-muted">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                        ref={fitCover}
                        src={item.image}
                        srcSet={coverSrcSet(item.image)}
                        sizes={CARD_COVER_SIZES}
                        alt=""
                        loading={priority ? "eager" : "lazy"}
                        fetchPriority={priority ? "high" : "auto"}
                        draggable={false}
                        className="block size-full object-cover transition-transform duration-300 ease-out group-hover/course:scale-[1.03] data-[fit=contain]:object-contain data-[fit=contain]:p-[12%]"
                        onLoad={(e) => fitCover(e.currentTarget)}
                        onError={(e) => { e.currentTarget.parentElement.hidden = true; }}
                    />
                </Link>
            )}

            <div className="flex flex-1 flex-col gap-3.5 p-4">
                <div className="flex min-w-0 items-start gap-3">
                    <span className="flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-md border bg-background">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                            src={item.language_logo || '/image/static/default.svg'}
                            alt=""
                            width={22}
                            height={22}
                            loading="lazy"
                            className="size-[22px] object-contain"
                            onError={(e) => {
                                e.currentTarget.onerror = null;
                                e.currentTarget.src = '/image/static/default.svg';
                            }}
                        />
                    </span>
                    <div className="min-w-0 flex-1">
                        <h3 className="text-sm leading-snug font-semibold">
                            <Link
                                href={`/course/${item.id}`}
                                // The course page is fully cached (lib/cachedData), so Partial Prefetching
                                // can fetch this course, not only the shared shell, before the click.
                                prefetch
                                className="line-clamp-2 rounded-sm text-foreground hover:text-primary-ink hover:underline hover:underline-offset-4 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
                                title={item.title}
                            >
                                {item.title}
                            </Link>
                        </h3>
                        <p className="mt-0.5 truncate tabular text-xs text-muted-foreground">
                            {[item.language_name, item.category_name].filter(Boolean).join(' / ') || t('general')}
                        </p>
                    </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                    <Badge variant="outline" className="text-muted-foreground">
                        <LevelIcon aria-hidden="true" />
                        {levelText}
                    </Badge>
                    <PriceTag course={item} />
                    {isOwned && <OwnershipBadge />}
                    {isEnrolled && <Badge variant="primary">{tCatalog("status.enrolled")}</Badge>}
                    {/* The learners' average, sent only from 3 ratings on (migration 20261103_013). */}
                    {rating > 0 ? (
                        <span
                            className="ml-auto flex items-center gap-1 text-xs font-medium text-foreground tabular"
                            title={t('rated', { rating: rating.toFixed(1) })}
                        >
                            <LuStar className="size-3.5 text-xp fill-xp/20" aria-hidden="true" />
                            <span className="sr-only">{tRatings("rating")}</span>
                            {rating.toFixed(1)}
                        </span>
                    ) : null}
                </div>

                {(recommended || estimatedExp > 0 || fit) && (
                    <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                        {recommended && <span>{t.rich('recommended', { min: recommended.min, max: recommended.max, lv: (chunks) => <span className="tabular text-foreground">{chunks}</span> })}</span>}
                        {/* Muted like the rest of the line: the card's colour stays on level, price and fit. */}
                        {estimatedExp > 0 && <span className="tabular">{t('exp', { exp: estimatedExp })}</span>}
                        {fit && (
                            <Badge variant={fit === 'suitable' ? 'success' : fit === 'too_early' ? 'warning' : 'muted'} className="ml-auto">
                                {t(`fit.${fit}`)}
                            </Badge>
                        )}
                    </p>
                )}

                <dl className="grid grid-cols-3 gap-px overflow-hidden rounded-md border bg-border">
                    {stats.map((stat) => (
                        <div key={stat.key} className="bg-card px-2.5 py-1.5">
                            <dt className="text-xs text-muted-foreground">{stat.label}</dt>
                            <dd className="text-sm font-medium tabular">{stat.value}</dd>
                        </div>
                    ))}
                </dl>

                <div className="mt-auto flex items-center gap-2 pt-0.5">
                    {status === 'authenticated' && (
                        <Button
                            type="button"
                            size="sm"
                            variant={isEnrolled ? 'soft' : 'default'}
                            className="flex-1"
                            onClick={() => handleSubmit(item.id)}
                            disabled={isBusy}
                        >
                            {isBusy ? (
                                <LuLoaderCircle className="animate-spin" aria-hidden="true" />
                            ) : isEnrolled ? (
                                <LuArrowRight aria-hidden="true" />
                            ) : canEnrollHere ? (
                                <LuPlus aria-hidden="true" />
                            ) : (
                                <LuCrown aria-hidden="true" />
                            )}
                            {registerMutation.isPending
                                ? t('enrolling')
                                : isEnrolled && canEnrollHere
                                    ? t('continue')
                                    : !canEnrollHere
                                        ? t('viewPricing')
                                        : premium
                                            ? t('start')
                                            : t('enrollFree')}
                        </Button>
                    )}

                    <Button
                        asChild
                        size="sm"
                        variant="outline"
                        className={status === 'authenticated' ? undefined : 'flex-1'}
                    >
                        <Link href={`/course/${item.id}`} aria-label={t('viewDetails', { title: item.title })}>
                            {t('details')}
                        </Link>
                    </Button>
                </div>
            </div>
        </article>
    );
};

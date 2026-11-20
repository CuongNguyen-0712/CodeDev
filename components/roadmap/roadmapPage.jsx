'use client';

import { Fragment, useMemo } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Link } from "@/i18n/navigation";
import { useSession } from 'next-auth/react';
import { useQuery } from '@tanstack/react-query';
import { roadmapQueries } from '@/queries/roadmap.query';
import { onboardingQueries } from '@/queries/premium.query';
import { levelMapping } from '@/constants/constants';
import { useListQueryState } from '@/hooks/useListQueryState';
import { LEVELS, onboardingFilter } from '@/lib/listFilters';
import { levelLabel as catalogLevelLabel } from '@/components/course/courseMeta';

import { ErrorReload } from '@/components/ui/error';
import SearchBar from '@/components/ui/searchBar';
import { RecommendationCard, RecommendationCardSkeleton } from '@/components/onboarding/recommendationCard';

import { Badge } from '@/components/shadcn/badge';
import { Button } from '@/components/shadcn/button';
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/shadcn/empty';
import { Skeleton } from '@/components/shadcn/skeleton';

import { LuArrowRight, LuChevronRight, LuMap, LuRoute, LuSearchX, LuSparkles } from 'react-icons/lu';

// roadmap.roadmaps.level is a level_enum.
const filterMapping = (tCatalog) => [
    {
        name: 'level',
        items: LEVELS.map((value) => ({ name: catalogLevelLabel(tCatalog, value), value })),
    },
];

const FALLBACK_LOGO = '/image/static/no_image.png';

function RoadmapRowSkeleton() {
    return (
        <li className="flex items-start gap-4 px-4 py-4 lg:gap-6">
            <Skeleton className="h-9 w-23 shrink-0 rounded-md" />
            <div className="min-w-0 flex-1 space-y-2">
                <Skeleton className="h-4 w-56 max-w-[60vw]" />
                <Skeleton className="h-3 w-full max-w-md" />
                <Skeleton className="h-3 w-2/3 max-w-sm" />
            </div>
            <div className="hidden w-44 shrink-0 space-y-2 self-center xl:block">
                <Skeleton className="h-2.5 w-36" />
                <Skeleton className="h-3 w-24" />
            </div>
            <Skeleton className="h-5 w-20 self-center max-lg:hidden" />
        </li>
    );
}

function LanguageStack({ languages }) {
    // The list query aggregates languages through LEFT JOINs, so a roadmap
    // without courses yields an empty placeholder object. Skip those.
    const items = languages.filter((lang) => lang && lang.id != null);
    // At most three tiles (two logos + "+N" when there are more) in a fixed-width slot, so every
    // row's title starts at the same x whatever the number of languages.
    const visible = items.slice(0, items.length > 3 ? 2 : 3);
    const extra = items.length - visible.length;
    const slot = "flex w-23 shrink-0 items-center -space-x-2";

    if (items.length === 0) {
        return (
            <span className={slot}>
                <span className="flex size-9 items-center justify-center rounded-md border bg-background text-muted-foreground">
                    <LuRoute className="size-4" aria-hidden="true" />
                </span>
            </span>
        );
    }

    return (
        <span className={slot} title={items.map((lang) => lang.name).join(', ')}>
            {visible.map((lang) => (
                <span
                    key={lang.id}
                    className="flex size-9 items-center justify-center overflow-hidden rounded-md border bg-background"
                >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                        src={lang.logo || FALLBACK_LOGO}
                        alt={lang.name || ''}
                        width={20}
                        height={20}
                        loading="lazy"
                        className="size-5 object-contain"
                        onError={(e) => {
                            e.currentTarget.onerror = null;
                            e.currentTarget.src = FALLBACK_LOGO;
                        }}
                    />
                </span>
            ))}
            {extra > 0 && (
                <span className="flex size-9 items-center justify-center rounded-md border bg-muted text-xs text-muted-foreground tabular">
                    +{extra}
                </span>
            )}
        </span>
    );
}

// The path drawn as one dot per step, so a 6-step and a 10-step roadmap differ at a glance.
// The first dot takes the brand hue: where the learner starts. The text beside it carries the count.
function PathStrip({ steps }) {
    if (steps < 1) return null;
    return (
        <span aria-hidden="true" className="flex h-3 items-center">
            {Array.from({ length: steps }, (_, index) => (
                <Fragment key={index}>
                    {index > 0 && <span className="h-px w-2.5 bg-border" />}
                    <span className={index === 0 ? 'size-2.5 rounded-full bg-primary' : 'size-1.5 rounded-full bg-muted-foreground/50'} />
                </Fragment>
            ))}
        </span>
    );
}

// Signed-in learners get three personalised courses next to the roadmaps; guests see nothing.
function RecommendedStrip() {
    const t = useTranslations('roadmap.list');
    const { status } = useSession();
    const { data, isLoading, isError, error, refetch } = useQuery(onboardingQueries.recommendations(status, 3, useLocale()));

    if (status !== 'authenticated') return null;

    const items = Array.isArray(data?.items) ? data.items.slice(0, 3) : [];
    if (!isLoading && !isError && items.length === 0) return null;

    return (
        <section aria-labelledby="roadmap-recommended-heading" className="flex flex-col gap-3">
            <div className="flex flex-wrap items-end justify-between gap-2">
                <div className="min-w-0 space-y-0.5">
                    <h2 id="roadmap-recommended-heading" className="flex items-center gap-2 text-sm font-medium text-foreground">
                        <LuSparkles className="size-4 text-primary-ink" aria-hidden="true" />
                        {t('recommended')}
                    </h2>
                    {data?.fallback && (
                        <p className="text-xs text-muted-foreground">
                            {t('popularFallback')}{' '}
                            <Link href="/onboarding" className="text-primary-ink underline-offset-4 hover:underline">
                                {t('personalise')}
                            </Link>
                        </p>
                    )}
                </div>
                <Button asChild variant="ghost" size="sm">
                    <Link href="/home">
                        {t('seeMore')}
                        <LuArrowRight />
                    </Link>
                </Button>
            </div>

            {isError ? (
                <ErrorReload compact data={error} refetch={refetch} title={t('recommendationsError')} />
            ) : (
                <ul
                    className="m-0 grid list-none gap-3 p-0 sm:grid-cols-2 lg:grid-cols-3"
                    aria-busy={isLoading || undefined}
                    aria-label={t('recommendedCourses')}
                >
                    {isLoading
                        ? Array.from({ length: 3 }, (_, index) => (
                            <li key={index}><RecommendationCardSkeleton compact /></li>
                        ))
                        : items.map((item, index) => (
                            <li key={item?.course?.id || index} className="animate-enter" style={{ '--enter-index': index % 20 }}>
                                <RecommendationCard item={item} compact maxReasons={2} />
                            </li>
                        ))}
                </ul>
            )}
        </section>
    );
}

export default function RoadmapPage() {
    const t = useTranslations('roadmap.list');
    const tCatalog = useTranslations('catalog');
    const { data, isLoading, isError, error, refetch } = useQuery(roadmapQueries.list());

    // The list is small and cached for every visitor, so it is filtered here; the URL keeps
    // the view (`?q=frontend&level=beginner`) shareable.
    const { status: sessionStatus } = useSession();
    // A completed onboarding opens the list on the learner's level; anyone else gets every roadmap.
    const { data: onboarding } = useQuery(onboardingQueries.status(sessionStatus));
    const suggested = useMemo(
        () => onboarding?.status === 'completed' ? onboardingFilter('roadmap', onboarding.preferences) : null,
        [onboarding]
    );
    const { search, filter, isFiltered: hasActiveFilters, setSearch, setFilter, reset } = useListQueryState('roadmap', { suggested });

    // Safely extract roadmaps array
    const roadmaps = useMemo(() => {
        if (!data) return [];
        if (Array.isArray(data)) return data;
        if (Array.isArray(data.data)) return data.data;
        return [];
    }, [data]);

    const filteredRoadmaps = useMemo(() => {
        const query = search.toLowerCase();
        const selectedLevels = filter.level || [];

        return roadmaps.filter((item) => {
            const matchesSearch =
                !query ||
                item.title?.toLowerCase().includes(query) ||
                item.description?.toLowerCase().includes(query);

            const matchesLevel = selectedLevels.length === 0 || selectedLevels.includes(item.level);

            return matchesSearch && matchesLevel;
        });
    }, [roadmaps, search, filter.level]);

    const showError = !isLoading && isError;
    const showEmpty = !isLoading && !isError && filteredRoadmaps.length === 0;
    const countLabel = isLoading
        ? t('loading')
        : showError
            ? t('unavailable')
            : t('count', { count: filteredRoadmaps.length });
    const emptyTitle = hasActiveFilters ? t('emptyFilteredTitle') : t('emptyTitle');
    const filterData = useMemo(() => filterMapping(tCatalog), [tCatalog]);

    return (
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 pt-6 pb-10 sm:px-6 lg:pt-10">
            <header className="space-y-2">
                <h1 className="text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
                    {t('title')}
                </h1>
                <p className="max-w-[60ch] text-sm text-muted-foreground">
                    {t('intro', { count: roadmaps?.length || 0 })}
                </p>
            </header>

            <RecommendedStrip />

            <section className="w-full" aria-label={t('searchLabel')}>
                <SearchBar
                    data={filterData}
                    filter={filter}
                    search={search}
                    resultsCount={filteredRoadmaps.length}
                    setSearch={setSearch}
                    setFilter={setFilter}
                    pending={isLoading}
                    placeholderText={t('searchPlaceholder')}
                />
            </section>

            <section aria-labelledby="roadmap-list-heading" className="flex flex-col gap-3">
                <h2 id="roadmap-list-heading" className="flex min-h-8 items-center gap-2 text-sm font-medium text-foreground">
                    <LuMap className="size-4 text-muted-foreground" aria-hidden="true" />
                    <span aria-live="polite">{countLabel}</span>
                </h2>

                {showError ? (
                    <div className="rounded-lg border">
                        <ErrorReload data={error} refetch={refetch} />
                    </div>
                ) : showEmpty ? (
                    <Empty className="border border-dashed">
                        <EmptyHeader>
                            <EmptyMedia variant="icon">
                                <LuSearchX aria-hidden="true" />
                            </EmptyMedia>
                            <EmptyTitle>
                                <h3 className="text-sm font-semibold">{emptyTitle}</h3>
                            </EmptyTitle>
                            <EmptyDescription className="max-w-[48ch]">
                                {hasActiveFilters
                                    ? t('emptyFilteredDescription')
                                    : t('emptyDescription')}
                            </EmptyDescription>
                        </EmptyHeader>
                        <EmptyContent>
                            {hasActiveFilters ? (
                                <Button variant="outline" size="sm" onClick={reset}>{t('resetFilters')}</Button>
                            ) : (
                                <Button asChild size="sm">
                                    <Link href="/course">{t('browseCourses')}</Link>
                                </Button>
                            )}
                        </EmptyContent>
                    </Empty>
                ) : (
                    <ul className="list-none divide-y overflow-hidden rounded-lg border bg-card">
                        {isLoading
                            ? Array.from({ length: 4 }, (_, index) => <RoadmapRowSkeleton key={index} />)
                            : filteredRoadmaps.map((roadmap, index) => {
                                const levelKey = roadmap.level?.toLowerCase();
                                const levelLabel = levelMapping[levelKey] ? tCatalog(`level.${levelKey}`) : roadmap.level || t('allLevels');
                                const nodeCount = parseInt(roadmap.nodes, 10) || 0;
                                const courseCount = parseInt(roadmap.courses, 10) || 0;
                                const languages = Array.isArray(roadmap.languages) ? roadmap.languages : [];

                                return (
                                    <li key={roadmap.id} className="animate-enter" style={{ '--enter-index': index % 20 }}>
                                        <Link
                                            href={`/roadmap/${roadmap.id}`}
                                            // Below lg (phones, and tablets beside the open sidebar): logos, text, route stacked. lg: logos | text over route | level.
                                            // xl: logos | text | route | level, so the route fills what used to be a blank band.
                                            className="group grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-4 gap-y-3 px-4 py-4 lg:grid-cols-[auto_minmax(0,1fr)_auto] lg:gap-y-2.5 xl:grid-cols-[auto_minmax(0,1fr)_11rem_auto] xl:gap-x-6 outline-none transition-colors hover:bg-accent/60 focus-visible:bg-accent/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset active:bg-accent"
                                        >
                                            <span className="lg:row-span-2 xl:row-span-1">
                                                <LanguageStack languages={languages} />
                                            </span>

                                            <div className="min-w-0 space-y-1 max-lg:col-start-1 max-lg:row-start-2">
                                                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                                                    <h3 className="text-base font-semibold text-foreground group-hover:text-primary-ink">
                                                        {roadmap.title}
                                                    </h3>
                                                    <Badge variant="muted" className="lg:hidden">{levelLabel}</Badge>
                                                </div>
                                                {roadmap.description && (
                                                    <p className="line-clamp-2 max-w-[72ch] text-sm text-muted-foreground">
                                                        {roadmap.description}
                                                    </p>
                                                )}
                                                {roadmap.first_step && (
                                                    <p className="pt-0.5 text-sm text-muted-foreground">
                                                        {t.rich('startsWith', { name: roadmap.first_step, step: (chunks) => <span className="font-medium text-foreground">{chunks}</span> })}
                                                    </p>
                                                )}
                                            </div>

                                            <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5 max-lg:col-start-1 max-lg:row-start-3 lg:col-start-2 lg:row-start-2 xl:col-start-3 xl:row-start-1 xl:flex-col xl:items-start xl:self-center">
                                                <PathStrip steps={nodeCount} />
                                                <p className="text-xs text-muted-foreground tabular">
                                                    {t('stepsAndCourses', { steps: nodeCount, courses: courseCount })}
                                                </p>
                                            </div>

                                            {/* Fixed width: "Beginner" and "Intermediate" rows keep the same text column. */}
                                            <div className="flex shrink-0 items-center justify-end gap-3 self-center max-lg:col-start-2 max-lg:row-span-3 max-lg:row-start-1 lg:col-start-3 lg:row-span-2 lg:row-start-1 lg:w-32 xl:col-start-4 xl:row-span-1">
                                                <Badge variant="muted" className="max-lg:hidden">{levelLabel}</Badge>
                                                <LuChevronRight
                                                    className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-foreground"
                                                    aria-hidden="true"
                                                />
                                            </div>
                                        </Link>
                                    </li>
                                );
                            })}
                    </ul>
                )}
            </section>
        </div>
    );
}

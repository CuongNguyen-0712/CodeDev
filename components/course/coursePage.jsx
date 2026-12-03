'use client'
import { useMemo } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { useSession } from "next-auth/react";

import { courseQueries } from "@/queries/course.query";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useListQueryState } from "@/hooks/useListQueryState";
import { LEVELS, onboardingFilter } from "@/lib/listFilters";
import { onboardingQueries } from "@/queries/premium.query";

import { ErrorReload } from "../ui/error";
import SearchBar from "../ui/searchBar";

import useInfiniteScroll from "@/hooks/useInfiniteScroll";

import { Button } from "@/components/shadcn/button";
import { Skeleton } from "@/components/shadcn/skeleton";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/shadcn/empty";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/shadcn/select";

import { CourseItem } from "./courseItem";
import { levelLabel } from "./courseMeta";

import { LuLibrary, LuLoaderCircle, LuSearchX } from "react-icons/lu";

// Static fields mirror the database (level_enum, access_model / commerce offers, rating 1..5 as a
// minimum); language, category, role, industry and skill options come from /api/course/filters
// (only ones that have courses; roles / industries / skills use their code as the value).
const staticFilters = (t, tCatalog) => [
    {
        name: 'level',
        items: LEVELS.map((value) => ({ name: levelLabel(tCatalog, value), value })),
    },
    {
        name: 'price',
        items: [
            { name: tCatalog('access.free'), value: 'free' },
            { name: tCatalog('access.premium'), value: 'paid' },
            { name: t('price.points'), value: 'points' },
            { name: t('price.money'), value: 'money' },
        ]
    },
    {
        name: 'rating',
        items: [1, 2, 3, 4, 5].map((value) => ({ name: t('stars', { value }), value: String(value) }))
    }
];

function CourseItemSkeleton() {
    return (
        <div className="flex h-full w-full flex-col gap-4 overflow-hidden rounded-lg border bg-card p-4" aria-hidden="true">
            <Skeleton className="-mx-4 -mt-4 aspect-video rounded-none" />
            <div className="flex items-start gap-3">
                <Skeleton className="size-9 rounded-md" />
                <div className="flex-1 space-y-1.5">
                    <Skeleton className="h-10 w-4/5" />
                    <Skeleton className="h-3 w-1/2" />
                </div>
            </div>
            <div className="flex gap-1.5">
                <Skeleton className="h-5 w-20" />
                <Skeleton className="h-5 w-12" />
            </div>
            <div className="mt-auto flex flex-col gap-4">
                <Skeleton className="h-12 w-full" />
                <div className="flex gap-2">
                    <Skeleton className="h-8 flex-1" />
                    <Skeleton className="h-8 w-20" />
                </div>
            </div>
        </div>
    );
}

export default function CoursePage({ stats = null }) {
    const t = useTranslations("course.catalog");
    const tCatalog = useTranslations("catalog");
    const { status: sessionStatus } = useSession();
    const isSignedIn = sessionStatus === 'authenticated';

    // A completed onboarding opens the catalog on the learner's level and role; anyone else gets the default view.
    const { data: onboarding } = useQuery(onboardingQueries.status(sessionStatus));
    const suggested = useMemo(
        () => onboarding?.status === 'completed' ? onboardingFilter('course', onboarding.preferences) : null,
        [onboarding]
    );

    const { search, filter, sort, params, isFiltered: hasActiveFilters, setSearch, setFilter, setSort, reset } = useListQueryState('course', { suggested });

    const locale = useLocale();
    const { data: filterOptions } = useQuery(courseQueries.filters(locale));

    const filterFields = useMemo(() => {
        const toItems = (rows = []) => rows.map((row) => ({ name: row.name, value: row.id }));
        const dynamic = [
            { name: 'language', items: toItems(filterOptions?.languages) },
            { name: 'category', items: toItems(filterOptions?.categories) },
            { name: 'role', items: toItems(filterOptions?.roles) },
            { name: 'industry', items: toItems(filterOptions?.industries) },
            { name: 'skill', items: toItems(filterOptions?.skills) },
        ].filter((field) => field.items.length > 0);
        return [...staticFilters(t, tCatalog), ...dynamic];
    }, [filterOptions, t, tCatalog]);

    const { data, isLoading, isError, isFetching, isPlaceholderData, fetchNextPage, hasNextPage, isFetchingNextPage, error, refetch } = useInfiniteQuery(
        courseQueries.list(params, { locale })
    );

    // While a new query loads, the previous results are only a placeholder: never page them.
    const { setRef } = useInfiniteScroll({
        hasMore: hasNextPage && !isPlaceholderData,
        isLoading: isFetchingNextPage,
        onLoadMore: () => {
            if (hasNextPage && !isPlaceholderData) {
                fetchNextPage();
            }
        },
    });

    // Sorted by the API (`?sort=`), so the order holds across pages that are not loaded yet.
    const courses = useMemo(() => data?.pages?.flatMap(page => page.data) ?? [], [data]);

    const showError = !isLoading && isError && courses.length === 0;
    // "0 courses" next to a load error reads as an empty catalog, so the count waits for real data.
    const countLabel = isLoading
        ? t('loading')
        : showError
            ? t('unavailable')
            : t('count', { count: courses.length, shown: `${courses.length}${hasNextPage ? '+' : ''}` });
    const showEmpty = !isLoading && !isError && courses.length === 0;

    return (
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 pt-6 pb-10 sm:px-6 lg:pt-10">
            <header className="space-y-2">
                <h1 className="text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
                    {t("title")}
                </h1>
                <p className="max-w-[60ch] text-sm text-muted-foreground">
                    {stats?.courses
                        ? t("summary", {
                            courses: stats.courses,
                            hasLanguages: String(Boolean(stats.languages)),
                            languages: stats.languages ?? 0,
                            hasFree: String(Boolean(stats.free_courses)),
                            free: stats.free_courses ?? 0,
                        })
                        : t("description")}
                </p>
            </header>

            <section className="w-full" aria-label={t("searchLabel")}>
                <SearchBar
                    data={filterFields}
                    filter={filter}
                    search={search}
                    resultsCount={courses.length}
                    setSearch={setSearch}
                    setFilter={setFilter}
                    pending={isLoading || (isFetching && isPlaceholderData)}
                    placeholderText={t("searchPlaceholder")}
                />
            </section>

            <section aria-labelledby="course-list-heading" className="flex flex-col gap-3">
                {/* Clearing filters lives in the SearchBar chip row; the empty state offers it too. */}
                <div className="flex flex-wrap items-center justify-between gap-3 min-h-8">
                    <h2 id="course-list-heading" className="flex items-center gap-2 text-sm font-medium text-foreground">
                        <LuLibrary className="size-4 text-muted-foreground" aria-hidden="true" />
                        <span aria-live="polite">{countLabel}</span>
                    </h2>
                    {(courses.length > 1 || sort) && (
                        <div className="flex items-center gap-2 text-xs text-muted-foreground">
                            <span id="course-sort-label">{t("sortBy")}</span>
                            <Select value={sort || 'default'} onValueChange={(value) => setSort(value === 'default' ? '' : value)}>
                                <SelectTrigger size="sm" className="h-8 w-36 text-xs" aria-labelledby="course-sort-label">
                                    <SelectValue placeholder={t("sortPlaceholder")} />
                                </SelectTrigger>
                                <SelectContent align="end">
                                    <SelectItem value="default">{t("sort.default")}</SelectItem>
                                    <SelectItem value="rating">{t("sort.rating")}</SelectItem>
                                    <SelectItem value="lessons">{t("sort.lessons")}</SelectItem>
                                    <SelectItem value="title">{t("sort.title")}</SelectItem>
                                </SelectContent>
                            </Select>
                        </div>
                    )}
                </div>

                {showError ? (
                    <ErrorReload data={error} refetch={refetch} />
                ) : showEmpty ? (
                    <Empty className="border">
                        <EmptyHeader>
                            <EmptyMedia variant="icon">
                                <LuSearchX aria-hidden="true" />
                            </EmptyMedia>
                            <EmptyTitle>
                                <h3 className="text-base font-semibold">
                                    {hasActiveFilters
                                        ? t('emptyFilteredTitle')
                                        : isSignedIn ? t('emptySignedInTitle') : t('emptyGuestTitle')}
                                </h3>
                            </EmptyTitle>
                            <EmptyDescription className="max-w-[48ch]">
                                {hasActiveFilters
                                    ? t('emptyFilteredText')
                                    : isSignedIn
                                        ? t('emptySignedInText')
                                        : t('emptyGuestText')}
                            </EmptyDescription>
                        </EmptyHeader>
                        <EmptyContent>
                            {hasActiveFilters ? (
                                <Button variant="outline" size="sm" onClick={reset}>
                                    {t("reset")}
                                </Button>
                            ) : isSignedIn && (
                                <Button asChild size="sm">
                                    <Link href="/learning">{t("goLearning")}</Link>
                                </Button>
                            )}
                        </EmptyContent>
                    </Empty>
                ) : (
                    <ul className="grid list-none grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
                        {isLoading
                            ? Array.from({ length: 6 }, (_, index) => (
                                <li key={index} className="flex"><CourseItemSkeleton /></li>
                            ))
                            : courses.map((item, index) => (
                                <li key={item.id} className="animate-enter flex min-w-0" style={{ '--enter-index': index % 20 }}>
                                    {/* The first row's covers are the page's largest paint: load them first. */}
                                    <CourseItem item={item} priority={index < 2} />
                                </li>
                            ))}
                    </ul>
                )}

                <div ref={setRef} className="flex min-h-8 items-center justify-center text-xs text-muted-foreground">
                    {isFetchingNextPage ? (
                        <span className="flex items-center gap-2">
                            <LuLoaderCircle className="size-3.5 animate-spin" aria-hidden="true" />
                            {t("loadingMore")}
                        </span>
                    ) : isError && courses.length > 0 ? (
                        <span className="flex items-center gap-2">
                            {error?.message || t('loadMoreFailed')}
                            <Button variant="link" size="xs" onClick={() => fetchNextPage()}>
                                {t("tryAgain")}
                            </Button>
                        </span>
                    ) : !hasNextPage && courses.length > 0 ? (
                        <span>{t("end")}</span>
                    ) : null}
                </div>
            </section>
        </div>
    );
}

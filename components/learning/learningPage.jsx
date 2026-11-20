'use client'

import { useMemo } from "react"
import { useLocale, useTranslations } from "next-intl"
import { Link } from "@/i18n/navigation"

import { ErrorReload } from "../ui/error";
import SearchBar from "../ui/searchBar";

import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { userQueries } from "@/queries/user.query";
import { useSession } from "next-auth/react";
import { useListQueryState } from "@/hooks/useListQueryState";
import { LEVELS, defaultFilter } from "@/lib/listFilters";
import useInfiniteScroll from "@/hooks/useInfiniteScroll";

import { Button } from "@/components/shadcn/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/shadcn/empty";
import { Skeleton } from "@/components/shadcn/skeleton";
import { Table, TableBody, TableHead, TableHeader, TableRow, TableCell } from "@/components/shadcn/table";

import LearningCourse from "./course";
import { levelLabel } from "@/components/course/courseMeta";

import { LuLibrary, LuLoaderCircle, LuSearchX, LuBookOpen } from "react-icons/lu";

// Values mirror the database: level_enum and status_course_enum (learning.register.status).
const STATUS_KEYS = { enrolled: 'enrolled', in_progress: 'inProgress', paused: 'paused', completed: 'completed', cancelled: 'cancelled' };

const filterMapping = (tCatalog) => [
    {
        name: 'level',
        items: LEVELS.map((value) => ({ name: levelLabel(tCatalog, value), value })),
    },
    {
        name: 'status',
        items: Object.entries(STATUS_KEYS).map(([value, key]) => ({ name: tCatalog(`status.${key}`), value })),
    },
];

const DEFAULT_FILTER = defaultFilter('learning');

function RowSkeleton() {
    return (
        <TableRow className="hover:bg-transparent">
            <TableCell className="py-3 pl-4 lg:w-full lg:max-w-0">
                <div className="flex items-center gap-3">
                    <Skeleton className="size-9 rounded-md" />
                    <div className="space-y-1.5">
                        <Skeleton className="h-4 w-56 max-w-[50vw]" />
                        <Skeleton className="h-3 w-32" />
                    </div>
                </div>
            </TableCell>
            <TableCell className="max-xl:hidden"><Skeleton className="h-4 w-20" /></TableCell>
            <TableCell className="max-lg:hidden"><Skeleton className="h-5 w-20" /></TableCell>
            <TableCell className="max-lg:hidden"><Skeleton className="h-1.5 w-44" /></TableCell>
            <TableCell className="max-lg:hidden pr-4"><Skeleton className="ml-auto h-8 w-28" /></TableCell>
        </TableRow>
    );
}

export function LearningPageSkeleton() {
    const t = useTranslations("learning.list");

    return (
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 pt-6 pb-10 sm:px-6 lg:pt-10 [&>*]:![animation:none]">
            <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
                <div className="space-y-2">
                    <h1 className="text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
                        {t("title")}
                    </h1>
                    <Skeleton className="h-4 w-48" />
                </div>
                <Skeleton className="h-9 w-36 rounded-md" />
            </header>

            <section className="w-full" aria-label={t("searchLabel")}>
                <div className="flex h-10 w-full items-center rounded-md border border-input bg-card px-3">
                    <Skeleton className="h-4 w-40" />
                </div>
            </section>

            <section className="flex flex-col gap-3">
                <div className="flex min-h-8 items-center gap-2">
                    <Skeleton className="size-4 rounded-full" />
                    <Skeleton className="h-4 w-28" />
                </div>

                <div className="overflow-hidden rounded-lg border bg-card">
                    <Table className="max-lg:block">
                        <TableHeader className="bg-muted/60 max-lg:sr-only">
                            <TableRow className="hover:bg-transparent">
                                <TableHead className="h-9 pl-4 text-xs font-medium text-muted-foreground">{t("columns.course")}</TableHead>
                                <TableHead className="h-9 text-xs font-medium text-muted-foreground max-xl:hidden">{t("columns.level")}</TableHead>
                                <TableHead className="h-9 text-xs font-medium text-muted-foreground">{t("columns.status")}</TableHead>
                                <TableHead className="h-9 text-xs font-medium text-muted-foreground">{t("columns.lessons")}</TableHead>
                                <TableHead className="h-9 pr-4 text-right text-xs font-medium text-muted-foreground">
                                    <span className="sr-only">{t("columns.actions")}</span>
                                </TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody className="max-lg:block">
                            {Array.from({ length: 5 }, (_, index) => (
                                <RowSkeleton key={index} />
                            ))}
                        </TableBody>
                    </Table>
                </div>
            </section>
        </div>
    );
}

export default function LearningPage({ viewerId }) {
    const t = useTranslations("learning.list");
    const tCatalog = useTranslations("catalog");
    const filterData = useMemo(() => filterMapping(tCatalog), [tCatalog]);
    const { status } = useSession();

    // `?status=` absent = enrolled + in progress; `?status=all` = every enrolment.
    const { search, filter, params: queryParams, isFiltered, setSearch, setFilter, reset: resetFilters } = useListQueryState('learning');
    const isAuthed = !!viewerId || status === 'authenticated';

    const {
        data,
        isLoading,
        isFetchingNextPage,
        error,
        isError,
        refetch,
        hasNextPage,
        fetchNextPage,
        isFetching,
        isPlaceholderData,
    } = useInfiniteQuery(userQueries.courseProgress(isAuthed ? 'authenticated' : status, queryParams, useLocale()));

    const courses = data?.pages?.flatMap(page => page?.data || []) || [];

    // The sentinel sits under the table, so the next page loads when the
    // user reaches the end of the list rather than whenever it is visible.
    const { setRef } = useInfiniteScroll({
        hasMore: hasNextPage && !isPlaceholderData,
        isLoading: isFetchingNextPage,
        onLoadMore: () => {
            if (hasNextPage && !isPlaceholderData) {
                fetchNextPage();
            }
        },
    });

    const showLoading = (!isAuthed || isLoading) && courses.length === 0;
    const showError = !showLoading && isError && courses.length === 0;
    const showEmpty = !showLoading && !isError && courses.length === 0;

    const { data: overview } = useQuery(userQueries.overview(isAuthed ? 'authenticated' : status, useLocale()));
    const counts = overview?.courses;
    const finding = counts
        ? [
            counts.in_progress?.length && t("summary.inProgress", { count: counts.in_progress.length }),
            counts.enrolled?.length && t("summary.notStarted", { count: counts.enrolled.length }),
            counts.completed?.length && t("summary.completed", { count: counts.completed.length }),
        ].filter(Boolean).join(" · ") || t("summary.none")
        : null;

    return (
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 pt-6 pb-10 sm:px-6 lg:pt-10">
            <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
                <div className="space-y-2">
                    <h1 className="text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
                        {t("title")}
                    </h1>
                    {finding ? (
                        <p className="text-sm text-muted-foreground tabular">{finding}</p>
                    ) : (
                        <Skeleton className="h-4 w-48" />
                    )}
                </div>
                <Button asChild variant="outline" className="self-start sm:self-auto">
                    <Link href="/course">
                        <LuLibrary />
                        {t("browse")}
                    </Link>
                </Button>
            </header>

            <section className="w-full" aria-label={t("searchLabel")}>
                <SearchBar
                    data={filterData}
                    filter={filter}
                    search={search}
                    resultsCount={courses.length}
                    setSearch={setSearch}
                    setFilter={setFilter}
                    defaultFilter={DEFAULT_FILTER}
                    pending={isLoading || (isFetching && isPlaceholderData)}
                    placeholderText={t("searchPlaceholder")}
                />
            </section>

            <section aria-labelledby="learning-list-heading" className="flex flex-col gap-3">
                {/* Clearing filters lives in the SearchBar chip row; no second reset here. */}
                <h2 id="learning-list-heading" className="flex min-h-8 items-center gap-2 text-sm font-medium text-foreground">
                    <LuBookOpen className="size-4 text-muted-foreground" aria-hidden="true" />
                    <span aria-live="polite">
                        {showLoading
                            ? t('loading')
                            : t('count', { count: courses.length, shown: `${courses.length}${hasNextPage ? '+' : ''}` })}
                    </span>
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
                                <h3 className="text-sm font-semibold">
                                    {isFiltered ? t('emptyFilteredTitle') : t('emptyTitle')}
                                </h3>
                            </EmptyTitle>
                            <EmptyDescription className="max-w-[48ch]">
                                {isFiltered
                                    ? t('emptyFilteredText')
                                    : t('emptyText')}
                            </EmptyDescription>
                        </EmptyHeader>
                        <EmptyContent>
                            {isFiltered ? (
                                <Button variant="outline" size="sm" onClick={resetFilters}>{t("reset")}</Button>
                            ) : (
                                <Button asChild size="sm">
                                    <Link href="/course"><LuLibrary />{t("browse")}</Link>
                                </Button>
                            )}
                        </EmptyContent>
                    </Empty>
                ) : (
                    <div className="overflow-hidden rounded-lg border bg-card">
                        <Table className="max-lg:block">
                            <TableHeader className="bg-muted/60 max-lg:sr-only">
                                <TableRow className="hover:bg-transparent">
                                    <TableHead className="h-9 pl-4 text-xs font-medium text-muted-foreground">{t("columns.course")}</TableHead>
                                    <TableHead className="h-9 text-xs font-medium text-muted-foreground max-xl:hidden">{t("columns.level")}</TableHead>
                                    <TableHead className="h-9 text-xs font-medium text-muted-foreground">{t("columns.status")}</TableHead>
                                    <TableHead className="h-9 text-xs font-medium text-muted-foreground">{t("columns.lessons")}</TableHead>
                                    <TableHead className="h-9 pr-4 text-right text-xs font-medium text-muted-foreground">
                                        <span className="sr-only">{t("columns.actions")}</span>
                                    </TableHead>
                                </TableRow>
                            </TableHeader>
                            <TableBody className="max-lg:block">
                                {showLoading
                                    ? Array.from({ length: 5 }, (_, index) => <RowSkeleton key={index} />)
                                    : courses.map((item, index) => (
                                        <LearningCourse key={item.id} item={item} index={index} />
                                    ))}
                            </TableBody>
                        </Table>
                    </div>
                )}

                <div ref={setRef} className="flex min-h-8 items-center justify-center text-xs text-muted-foreground">
                    {isFetchingNextPage ? (
                        <span className="flex items-center gap-2">
                            <LuLoaderCircle className="size-3.5 animate-spin" aria-hidden="true" />
                            {t("loadingMore")}
                        </span>
                    ) : !hasNextPage && (data?.pages?.length || 0) > 1 ? (
                        // Only after scrolling through more than one page; a short list needs no end marker.
                        <span>{t("end")}</span>
                    ) : null}
                </div>
            </section>
        </div>
    );
}

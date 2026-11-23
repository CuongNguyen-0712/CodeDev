'use client';

import SignInLink from "@/components/auth/signInLink";
import { useLocale, useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { useQuery } from "@tanstack/react-query";
import { userQueries } from "@/queries/user.query";
import { useSession } from "next-auth/react";
import { ExpProgress, RankBadge, levelProgress } from "@/components/ui/level";
import { ErrorReload } from "../ui/error";

import { Avatar, AvatarFallback, AvatarImage } from "@/components/shadcn/avatar";
import { Button } from "@/components/shadcn/button";
import { Skeleton } from "@/components/shadcn/skeleton";
import { cn } from "@/lib/utils";

import { LuChevronRight, LuCoins, LuLibrary, LuLogIn, LuSparkles, LuTrophy, LuUserPen } from "react-icons/lu";

function getInitials(name) {
    return String(name || '')
        .trim()
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map(part => part[0]?.toUpperCase())
        .join('') || 'U';
}

function OverviewSkeleton() {
    const t = useTranslations("home.overview");
    return (
        <div
            className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between"
            aria-busy="true"
            aria-label={t("loading")}
        >
            <div className="flex items-start gap-4">
                <Skeleton className="size-14 shrink-0 rounded-full sm:size-16" />
                <div className="space-y-2.5">
                    <Skeleton className="h-4 w-24" />
                    <Skeleton className="h-9 w-56 max-w-[60vw]" />
                    <Skeleton className="h-4 w-72 max-w-[60vw]" />
                    <Skeleton className="h-8 w-28" />
                </div>
            </div>
            <Skeleton className="h-[210px] w-full rounded-2xl lg:w-[26rem]" />
        </div>
    );
}

function OverallRank({ status }) {
    const t = useTranslations("home.overview");
    const locale = useLocale();
    const { data } = useQuery(userQueries.ranks(status));
    const overall = data?.overall;

    return (
        <div className="mt-3 flex items-center justify-between gap-2 text-xs text-muted-foreground">
            <span className="flex min-w-0 items-center gap-2">
                <span className="shrink-0">{t("overallRank")}</span>
                {overall ? <RankBadge tier={overall.tier} title={overall.title} /> : null}
                {overall?.position ? <span className="font-semibold text-foreground tabular">#{overall.position.toLocaleString(locale)}</span> : null}
            </span>
            <Link href="/ranking" className="ml-2 shrink-0 font-medium text-primary-ink hover:underline">
                {t("leaderboard")}
            </Link>
        </div>
    );
}

export default function HomeOverview({ viewerId }) {
    const t = useTranslations("home.overview");
    const locale = useLocale();
    const { status } = useSession();

    const isAuthed = !!viewerId || status === 'authenticated';
    const isSessionLoading = !isAuthed && status === 'loading';

    const { data, isLoading, error, isError, refetch } = useQuery(userQueries.me(isAuthed ? 'authenticated' : status));

    const showLoading = isSessionLoading || (isAuthed && isLoading);

    const displayName = data?.name || data?.username || t("defaultName");

    const progress = levelProgress(data);

    if (showLoading) {
        return <OverviewSkeleton />;
    }

    if (isError) {
        return (
            <ErrorReload
                data={error || { status: 500, message: t("loadFailed") }}
                refetch={refetch}
            />
        );
    }

    if (!isAuthed) {
        return (
            <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
                <div className="space-y-2">
                    <h1 className="text-2xl font-semibold tracking-tight text-foreground sm:text-3xl lg:text-4xl">
                        {t("guestTitle")}
                    </h1>
                    <p className="max-w-[60ch] text-sm text-muted-foreground">
                        {t("guestText")}
                    </p>
                </div>
                <div className="flex flex-wrap gap-2">
                    <Button asChild>
                        <SignInLink>
                            <LuLogIn />
                            {t("signIn")}
                        </SignInLink>
                    </Button>
                    <Button asChild variant="outline">
                        <Link href="/course">
                            <LuLibrary />
                            {t("browse")}
                        </Link>
                    </Button>
                </div>
            </header>
        );
    }

    return (
        <header className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between lg:gap-5">
            <div className="flex min-w-0 items-start gap-4">
                <Avatar className="size-12 border sm:size-14 lg:size-16">
                    <AvatarImage src={data?.image || undefined} alt="" className="object-cover" />
                    <AvatarFallback className="bg-primary-soft text-base font-semibold text-primary-soft-foreground">
                        {getInitials(displayName)}
                    </AvatarFallback>
                </Avatar>

                <div className="min-w-0 space-y-1 lg:space-y-2">
                    <h1 className="text-2xl font-semibold tracking-tight break-words text-foreground sm:text-3xl lg:text-4xl">
                        {displayName}
                    </h1>
                    <p className="line-clamp-2 max-w-[60ch] text-sm text-muted-foreground">
                        {data?.bio || t("bioFallback")}
                    </p>
                    <Button asChild variant="outline" size="sm" className="mt-1">
                        <Link href="/settings">
                            <LuUserPen />
                            {t("editProfile")}
                        </Link>
                    </Button>
                </div>
            </div>

            {/* Level, EXP, and Points Gamified Card */}
            <div className="w-full shrink-0 rounded-lg border border-border bg-card p-3.5 sm:p-4 lg:w-[26rem]">
                {/* Card Top: Level Badge + Rank Title + Ledger link */}
                <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                        <div className="flex shrink-0 text-xp">
                            <LuTrophy className="size-5" aria-hidden="true" />
                        </div>
                        <div className="min-w-0">
                            <div className="flex items-center gap-2">
                                <span className="tabular text-base font-bold text-foreground">
                                    {t("level", { level: progress.level })}
                                </span>
                                {progress.title && (
                                    <span className="truncate rounded-full bg-xp-soft px-2.5 py-0.5 tabular text-xs font-semibold text-xp">
                                        {progress.title}
                                    </span>
                                )}
                            </div>
                            <p className="mt-0.5 tabular text-xs text-muted-foreground">
                                {progress.isMax
                                    ? t("maxLevel")
                                    : t("toNext", { exp: progress.toNext.toLocaleString(locale), level: progress.nextLevel })}
                            </p>
                        </div>
                    </div>

                    <Link
                        href="/profile"
                        className="flex shrink-0 items-center gap-1 tabular text-xs font-medium text-muted-foreground hover:text-foreground"
                        title={t("historyTitle")}
                    >
                        <span>{t("history")}</span>
                        <LuChevronRight className="size-3.5" aria-hidden="true" />
                    </Link>
                </div>

                {/* Progress bar: the EXP still needed is already written above, so no second label */}
                <div className="mt-4">
                    <div
                        role="progressbar"
                        aria-label={t("progressLabel", { level: progress.level, percent: progress.percent })}
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-valuenow={progress.percent}
                        className="h-2 w-full overflow-hidden rounded-full bg-xp-soft"
                    >
                        <div
                            className="h-full rounded-full bg-xp"
                            style={{ width: `${progress.percent}%` }}
                        />
                    </div>
                </div>

                {/* Metric Chips Grid (2 distinct tokenized cards for EXP & Points) */}
                <div className="mt-3 grid grid-cols-2 gap-2.5 border-t border-border pt-3 sm:mt-4 sm:gap-3">
                    <div className="rounded-md border border-border bg-muted p-2.5 sm:p-3">
                        <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                            <LuSparkles className="size-3.5 text-primary-ink" aria-hidden="true" />
                            <span>{t("experience")}</span>
                        </div>
                        <div className="mt-1 flex items-baseline gap-1">
                            <span className="text-lg font-bold tabular tracking-tight text-foreground">
                                {progress.exp.toLocaleString(locale)}
                            </span>
                            <span className="tabular text-xs font-medium text-muted-foreground">EXP</span>
                        </div>
                    </div>

                    <div className="rounded-md border border-border bg-muted p-2.5 sm:p-3">
                        <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                            <LuCoins className="size-3.5 text-warning" aria-hidden="true" />
                            <span>{t("points")}</span>
                        </div>
                        <div className="mt-1 flex items-baseline gap-1">
                            <span className="text-lg font-bold tabular tracking-tight text-foreground">
                                {(Number(data?.points) || 0).toLocaleString(locale)}
                            </span>
                            <span className="tabular text-xs font-medium text-muted-foreground">{t("pointsUnit")}</span>
                        </div>
                    </div>
                </div>

                {/* Overall rank: tier, position, link to the leaderboard */}
                <OverallRank status={status} />
            </div>
        </header>
    );
}

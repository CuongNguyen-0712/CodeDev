'use client';

import { useLocale, useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { useSession } from "next-auth/react";
import { useQuery } from "@tanstack/react-query";

import { userQueries } from "@/queries/user.query";
import { BOARDS } from "@/lib/ranking";

import { RankBadge, RankProgress } from "@/components/ui/level";
import { ErrorReload } from "@/components/ui/error";
import { Button } from "@/components/shadcn/button";
import { Skeleton } from "@/components/shadcn/skeleton";

import { LuArrowRight } from "react-icons/lu";

/** Tier, position and progress on each board. `ranks`: { overall, exp, points } standings. */
export function RankSummary({ ranks, headingId = "ranks-heading", title, own = false, action = null }) {
    const t = useTranslations("ranking");
    const tBoard = useTranslations("shell.level");
    const locale = useLocale();
    return (
        <section aria-labelledby={headingId} className="flex min-w-0 flex-col gap-3">
            <div className="flex min-h-8 items-center justify-between gap-3">
                <h2 id={headingId} className="text-base font-semibold text-foreground">{title ?? t("summary.title")}</h2>
                {action}
            </div>
            <ul className="m-0 grid list-none gap-px overflow-hidden rounded-lg border bg-border p-0 sm:grid-cols-3">
                {BOARDS.map((board) => {
                    const standing = ranks?.[board];
                    return (
                        <li key={board} className="flex min-w-0 flex-col gap-2 bg-card px-4 py-3">
                            <div className="flex items-center justify-between gap-2">
                                <span className="text-xs font-medium text-muted-foreground">{tBoard(`boards.${board}`)}</span>
                                <span className="text-sm font-semibold tabular">
                                    {standing?.position ? `#${standing.position.toLocaleString(locale)}` : (
                                        <span className="text-xs font-medium text-muted-foreground">{t("summary.notRanked")}</span>
                                    )}
                                </span>
                            </div>
                            <div className="flex flex-wrap items-center gap-2">
                                <RankBadge tier={standing?.tier} title={standing?.title} />
                                <span className="text-xs text-muted-foreground tabular">
                                    {(standing?.allTimeScore || 0).toLocaleString(locale)} {t(`units.${board}`)}
                                </span>
                            </div>
                            {own ? <RankProgress standing={standing} unit={t(`units.${board}`)} /> : null}
                        </li>
                    );
                })}
            </ul>
            {own ? <p className="text-xs text-muted-foreground">{t("formula")}</p> : null}
        </section>
    );
}

/** The signed-in learner's ranks (own profile). */
export function MyRankSummary() {
    const t = useTranslations("ranking");
    const { status } = useSession();
    const { data, isLoading, isError, error, refetch } = useQuery(userQueries.ranks(status));

    if (isLoading) {
        return (
            <div className="space-y-3" role="status" aria-busy="true" aria-label={t("summary.loading")}>
                <Skeleton className="h-6 w-24" />
                <Skeleton className="h-28 w-full rounded-lg" />
            </div>
        );
    }
    if (isError) return <ErrorReload data={error} refetch={refetch} compact title={t("summary.loadFailed")} />;

    const leaderboardLink = (
        <Button asChild variant="link" size="sm" className="h-auto px-0">
            <Link href="/ranking">{t("summary.leaderboard")}<LuArrowRight /></Link>
        </Button>
    );

    // No score on any board yet: one line instead of three "Not ranked yet" rows.
    if (BOARDS.every((board) => !data?.[board]?.allTimeScore)) {
        return (
            <section aria-labelledby="profile-ranks-heading" className="flex min-w-0 flex-col gap-3">
                <div className="flex min-h-8 items-center justify-between gap-3">
                    <h2 id="profile-ranks-heading" className="text-base font-semibold text-foreground">{t("summary.title")}</h2>
                    {leaderboardLink}
                </div>
                <p className="rounded-lg border border-dashed px-4 py-3 text-sm text-muted-foreground">
                    {t("summary.first")}
                </p>
            </section>
        );
    }

    return (
        <RankSummary
            ranks={data}
            headingId="profile-ranks-heading"
            own
            action={leaderboardLink}
        />
    );
}

'use client';
import { useEffect, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { useSession } from "next-auth/react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { LuAward, LuCoins, LuCrown, LuSparkles, LuTrophy } from "react-icons/lu";

import { cn } from "@/lib/utils";
import { userQueries } from "@/queries/user.query";
import { userKeys } from "@/keys/user.keys";
import { rankUps } from "@/lib/ranking";
import { readRankBaseline, writeRankBaseline } from "@/lib/rankBaseline";
import { notify } from "@/components/ui/alert";
import { useRewardsStore } from "@/stores/rewardsStore";
import { useCountUp } from "@/hooks/useCountUp";
import { Button } from "@/components/shadcn/button";
import { Progress } from "@/components/shadcn/progress";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "@/components/shadcn/dialog";

/**
 * User Level from EXP (see docs/learning-rewards-redesign-plan.md). The server sends
 * { exp, level, levelTitle, levelMinExp, nextLevelMinExp } on /api/user/me; Level only grows
 * with EXP and never changes when points are spent.
 */
export function levelProgress(user) {
    const exp = Number(user?.exp) || 0;
    const level = Number(user?.level) || 1;
    const minExp = Number(user?.levelMinExp) || 0;
    const nextMinExp = user?.nextLevelMinExp == null ? null : Number(user.nextLevelMinExp);
    const isMax = nextMinExp == null;
    const span = isMax ? 1 : Math.max(1, nextMinExp - minExp);
    const percent = isMax ? 100 : Math.min(100, Math.max(0, Math.round(((exp - minExp) / span) * 100)));

    return {
        exp,
        level,
        title: user?.levelTitle || null,
        nextLevel: isMax ? null : level + 1,
        toNext: isMax ? 0 : Math.max(0, nextMinExp - exp),
        percent,
        isMax,
    };
}

export function LevelBadge({ level, title, className }) {
    const t = useTranslations("shell.level");
    return (
        <span
            className={cn(
                "inline-flex items-center gap-1 rounded-full bg-xp-soft px-2 py-0.5 text-xs font-semibold text-xp tabular",
                className
            )}
        >
            <LuTrophy className="size-3" aria-hidden="true" />
            {t("badge", { level: Number(level) || 1 })}
            {title ? <span className="font-medium opacity-80">· {title}</span> : null}
        </span>
    );
}

/**
 * The EXP bar itself. When `percent` rises after the first render (a reward landed), one light
 * band crosses the filled part; not on a fall (a new level starts lower) nor at max level.
 */
export function ExpBar({ percent, isMax = false, label, className }) {
    const [seen, setSeen] = useState(percent);
    const [sweeping, setSweeping] = useState(false);
    // Adjusted during render, so the band mounts in the same commit as the wider fill.
    // Object.is: a NaN percent (malformed /me) equals itself here, so it cannot loop.
    if (!Object.is(percent, seen)) {
        setSeen(percent);
        setSweeping(percent > seen && !isMax);
    }

    return (
        <div
            role="progressbar"
            aria-label={label}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percent}
            className={cn("h-1.5 w-full overflow-hidden rounded-full bg-xp-soft", className)}
        >
            <div className="relative h-full overflow-hidden rounded-full bg-xp transition-[width] duration-500 motion-reduce:transition-none" style={{ width: `${percent}%` }}>
                {sweeping && (
                    <span
                        data-slot="exp-sheen"
                        aria-hidden="true"
                        className="absolute inset-0 -translate-x-full animate-sheen bg-linear-to-r from-transparent via-white/50 to-transparent"
                        onAnimationEnd={() => setSweeping(false)}
                    />
                )}
            </div>
        </div>
    );
}

/** Progress towards the next level. `compact` renders a thin bar without labels. */
export function ExpProgress({ user, compact = false, className }) {
    const t = useTranslations("shell.level");
    const locale = useLocale();
    const p = levelProgress(user);
    const label = p.isMax
        ? t("ariaMax", { level: p.level })
        : t("ariaNext", { level: p.level, exp: p.toNext.toLocaleString(locale), next: p.nextLevel });

    const bar = <ExpBar percent={p.percent} isMax={p.isMax} label={label} className={compact ? "h-1" : undefined} />;

    if (compact) return <div className={className}>{bar}</div>;

    return (
        <div className={cn("grid gap-1.5", className)}>
            <div className="flex items-center justify-between gap-2 text-xs">
                <LevelBadge level={p.level} title={p.title} />
                <span className="tabular text-muted-foreground">
                    {p.isMax ? t("exp", { exp: p.exp.toLocaleString(locale) }) : t("expToNext", { exp: p.toNext.toLocaleString(locale), level: p.nextLevel })}
                </span>
            </div>
            {bar}
        </div>
    );
}

// --------------------------------------------------------------------------- ranks
// Tier 1-6 tints from the existing status tokens; the tier name is always shown as text.
const TIER_STYLES = {
    1: "bg-muted text-muted-foreground border-border",
    2: "bg-info-soft text-info border-info/20",
    3: "bg-success-soft text-success border-success/20",
    4: "bg-warning-soft text-warning border-warning/20",
    5: "bg-xp-soft text-xp border-xp/20",
    6: "bg-primary-soft text-primary-soft-foreground border-primary/15",
};

export const tierStyle = (tier) => TIER_STYLES[tier] || TIER_STYLES[1];

/** Tier name of a leaderboard (docs/ranking-plan.md §3). */
export function RankBadge({ tier, title, className }) {
    const t = useTranslations("shell.level");
    const Icon = Number(tier) >= 6 ? LuCrown : LuAward;
    return (
        <span
            className={cn(
                "inline-flex w-fit shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-semibold whitespace-nowrap",
                tierStyle(Number(tier)),
                className
            )}
        >
            <Icon className="size-3" aria-hidden="true" />
            {title || t("unranked")}
        </span>
    );
}

/** Progress of a standing (lib/ranking toStanding) towards the next tier. */
export function RankProgress({ standing, unit, className }) {
    const t = useTranslations("shell.level");
    const locale = useLocale();
    if (!standing) return null;
    const label = standing.next
        ? t("tierToNext", { amount: standing.toNext.toLocaleString(locale), unit: unit ?? t("pointsUnit"), title: standing.next.title })
        : t("topTier");

    return (
        <div className={cn("grid gap-1", className)}>
            <Progress
                value={standing.percent}
                getValueLabel={() => label}
                aria-label={t("tierProgress", { label })}
                className="h-1.5 bg-muted"
            />
            <span className="text-xs text-muted-foreground tabular">{label}</span>
        </div>
    );
}

/**
 * Level, a thin EXP bar and the point balance for pages without the app navbar (learning
 * workspace, course detail). Links to the profile, where the EXP history lives.
 */
export function LevelPointsChip({ className }) {
    const t = useTranslations("shell.level");
    const locale = useLocale();
    const { status } = useSession();
    const { data } = useQuery(userQueries.me(status));
    // null until /me answers, so the balance shows at once and only a later change counts.
    const shownPoints = useCountUp(data ? Number(data.points) || 0 : null);
    if (status !== "authenticated" || !data) return null;

    const p = levelProgress(data);
    return (
        <Link
            href="/profile"
            className={cn(
                "flex shrink-0 items-center gap-2 rounded-md px-2 py-1 text-xs hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring",
                className
            )}
            aria-label={t("chip", { level: p.level, exp: p.exp.toLocaleString(locale), points: (Number(data.points) || 0).toLocaleString(locale) })}
        >
            <span className="font-semibold text-xp tabular">{t("badge", { level: p.level })}</span>
            <ExpProgress user={data} compact className="w-16 max-sm:hidden" />
            <span className="flex items-center gap-1 text-muted-foreground tabular">
                <LuCoins className="size-3.5 text-warning" aria-hidden="true" />
                {(shownPoints ?? 0).toLocaleString(locale)}
            </span>
        </Link>
    );
}

// --------------------------------------------------------------------------- reward feedback
/**
 * One toast per award ("+20 points · +15 EXP") and, when the level went up, the level-up dialog.
 * `rewards`: { awardedPoints, awardedExp, level?, previousLevel? } as returned by the server.
 * `id` de-duplicates against the realtime toast of the same event.
 */
export function announceRewards(rewards, { title, id } = {}) {
    const points = Number(rewards?.awardedPoints) || 0;
    const exp = Number(rewards?.awardedExp) || 0;
    // Texts are built with `t` in RankUpWatcher (a mounted component), so callers stay unchanged.
    const { pushToast } = useRewardsStore.getState();
    if (points > 0 || exp > 0 || title) pushToast({ title, points, exp, id });

    // Earned once per user, so the code identifies the toast across tabs and redeliveries.
    for (const achievement of rewards?.achievements || []) {
        pushToast({ achievement });
    }

    // RankUpWatcher refetches the ranks and toasts a new tier.
    if (points > 0 || exp > 0) useRewardsStore.getState().bumpRewards();

    const level = Number(rewards?.level) || 0;
    const previousLevel = Number(rewards?.previousLevel) || 0;
    if (level > previousLevel && previousLevel > 0) {
        useRewardsStore.getState().showLevelUp({ level, previousLevel });
    }
}

/**
 * Mounted once in the root providers: after a reward, fetches the learner's ranks and toasts each
 * board whose tier went up (no dialog: the level-up dialog stays the main moment, ranking-plan §8).
 * The comparison baseline lives in localStorage (lib/rankBaseline), so page loads fetch nothing.
 */
export function RankUpWatcher() {
    const t = useTranslations("shell.level");
    const { data: session, status } = useSession();
    const queryClient = useQueryClient();
    const rewardsSeq = useRewardsStore((s) => s.rewardsSeq);
    const toasts = useRewardsStore((s) => s.toasts);
    // The disabled observer still receives ranks that other components (home overview, rank summary) load.
    const { data } = useQuery({ ...userQueries.ranks(status), enabled: status === 'authenticated' && rewardsSeq > 0 });
    const last = useRef(null);
    const userId = session?.user?.id;

    useEffect(() => {
        if (!data || !userId) return;
        // shortcut: no baseline on a fresh browser means the first reward cannot toast a rank-up; fetch ranks on mount again if that matters
        // Compare only snapshots of the same account (sign-out / switch resets the baseline).
        const before = last.current?.userId === userId ? last.current.ranks : readRankBaseline(userId);
        for (const up of rankUps(before, data)) {
            // rankUps only yields BOARDS, each of which has a shell.level.boards key.
            notify(200, t("rankUp", { title: up.title, board: t(`boards.${up.board}`) }), { id: `rank-up-${up.board}-${up.title}`, kind: "rank" });
        }
        last.current = { userId, ranks: data };
        writeRankBaseline(userId, data);
    }, [data, userId, t]);

    useEffect(() => {
        if (!toasts.length) return;
        useRewardsStore.getState().clearToasts();
        for (const { achievement: a, title, points, exp, id } of toasts) {
            if (a) {
                notify(200, t(a.exp > 0 ? "reward.achievementExp" : "reward.achievement", { title: a.title, exp: a.exp }), { id: `achievement:${a.code}`, kind: "achievement" });
                continue;
            }
            // The amounts are the headline; what earned them (lesson, challenge, post) is the line under it.
            const key = (points > 0 ? "points" : "") + (exp > 0 ? (points > 0 ? "Exp" : "exp") : "");
            if (key) notify(200, t(`reward.${key}`, { points, exp }), { id, kind: "reward", description: title || undefined });
            else notify(200, title, { id, kind: "reward" });
        }
    }, [toasts, t]);

    useEffect(() => {
        // cancelRefetch: false reuses a fetch already in flight (the `enabled` flip just started one); the default would cancel it and the server would run both.
        if (rewardsSeq > 0) queryClient.invalidateQueries({ queryKey: userKeys.ranks() }, { cancelRefetch: false });
    }, [rewardsSeq, queryClient]);

    return null;
}

/** Mounted once in the root providers; opens when announceRewards reports a level-up. */
export function LevelUpDialog() {
    const t = useTranslations("shell.level.levelUp");
    const tc = useTranslations("common");
    const levelUp = useRewardsStore((s) => s.levelUp);
    const close = useRewardsStore((s) => s.closeLevelUp);
    // The store clears levelUp on close; keep the last one so the closing animation does not show level 0.
    const [shown, setShown] = useState(levelUp);
    if (levelUp && levelUp !== shown) setShown(levelUp);

    const gained = shown ? shown.level - shown.previousLevel : 0;

    return (
        <Dialog open={Boolean(levelUp)} onOpenChange={(open) => !open && close()}>
            <DialogContent className="sm:max-w-sm text-center">
                <DialogHeader className="items-center">
                    <span className="mb-2 flex size-14 items-center justify-center rounded-full bg-xp-soft text-xp">
                        <LuSparkles className="size-7" aria-hidden="true" />
                    </span>
                    <DialogTitle className="text-xl">{t("title", { level: shown?.level ?? 0 })}</DialogTitle>
                    <DialogDescription>
                        {gained > 1
                            ? t("several", { gained, next: (shown?.level || 0) + 1 })
                            : t("one", { level: shown?.level ?? 0 })}
                    </DialogDescription>
                </DialogHeader>
                <DialogFooter className="sm:justify-center">
                    <Button onClick={close}>{tc("continue")}</Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}

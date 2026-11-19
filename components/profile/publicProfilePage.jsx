'use client';

import { useFormatter, useLocale, useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { useSession } from "next-auth/react";

import { CourseList, LanguageList, Stat, initials } from "@/components/profile/profilePage";
import { RankSummary } from "@/components/ranking/rankSummary";
import { ExpProgress, LevelBadge, levelProgress } from "@/components/ui/level";
import { ImageLightbox } from "@/components/ui/imageLightbox";

import { Button } from "@/components/shadcn/button";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/shadcn/avatar";

import { LuCircleCheck, LuCode, LuEyeOff, LuMessageSquare, LuSparkles, LuTrophy } from "react-icons/lu";

/**
 * Another learner's profile as everyone sees it (docs/ui-ux/PROFILE_AND_LEADERBOARD_PLAN.md §3).
 * `profile` comes from profileService.getPublicProfile: no email, points or orders.
 */
export default function PublicProfilePage({ profile }) {
    const t = useTranslations("profile");
    const format = useFormatter();
    const locale = useLocale();
    const { data: session } = useSession();
    const isSelf = session?.user?.id === profile.id;

    const displayName = profile.nickname || profile.username;
    const progress = levelProgress(profile);
    const byStatus = profile.byStatus || {};
    const completed = Number(byStatus.completed) || 0;
    const inProgress = Number(byStatus.in_progress) || 0;
    const courses = Array.isArray(profile.courses) ? profile.courses : [];
    const languages = Array.isArray(profile.languages) ? profile.languages : [];
    const sinceDate = profile.memberSince ? new Date(profile.memberSince) : null;
    const since = sinceDate && !Number.isNaN(sinceDate.getTime())
        ? format.dateTime(sinceDate, { month: "short", year: "numeric" })
        : null;

    return (
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 pt-6 pb-10 sm:px-6 lg:pt-10">
            {isSelf ? (
                <div className="flex flex-col gap-2 rounded-lg border border-primary/20 bg-primary-soft px-4 py-3 text-sm text-primary-soft-foreground sm:flex-row sm:items-center sm:justify-between">
                    <p>{t("public.selfNote")}</p>
                    <div className="flex gap-4">
                        <Link href="/settings#settings-privacy" className="font-medium underline underline-offset-4">
                            {t("public.changeShown")}
                        </Link>
                        <Link href="/profile" className="font-medium underline underline-offset-4">
                            {t("public.myProfile")}
                        </Link>
                    </div>
                </div>
            ) : null}

            <header className="flex flex-col gap-4 md:flex-row md:items-start">
                <div className="flex min-w-0 items-start gap-4">
                    <ImageLightbox src={profile.image} alt={displayName} caption={displayName} variant="avatar" label={t("viewPhoto")} className="shrink-0 rounded-full">
                        <Avatar className="size-16 border sm:size-20">
                            <AvatarImage src={profile.image || undefined} alt="" className="object-cover" />
                            <AvatarFallback className="bg-primary-soft text-lg font-semibold text-primary-soft-foreground">
                                {initials(displayName)}
                            </AvatarFallback>
                        </Avatar>
                    </ImageLightbox>
                    <div className="min-w-0 space-y-2">
                        <h1 title={displayName} className="line-clamp-2 text-2xl font-semibold tracking-tight break-words text-foreground md:text-4xl">
                            {displayName}
                        </h1>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm text-muted-foreground">
                            <span className="tabular">@{profile.username}</span>
                            {since ? <span>{t("public.memberSince", { date: since })}</span> : null}
                            <LevelBadge level={progress.level} title={progress.title} />
                        </div>
                    </div>
                </div>
                {session?.user?.id && !isSelf ? (
                    <Button asChild size="sm" className="w-full md:ml-auto md:w-auto">
                        <Link href={`/messages/new?to=${encodeURIComponent(profile.id)}`}>
                            <LuMessageSquare aria-hidden="true" />
                            {t("public.message")}
                        </Link>
                    </Button>
                ) : null}
            </header>

            <div className="overflow-hidden rounded-lg border">
                <dl className="m-0 grid grid-cols-2 gap-px bg-border sm:grid-cols-4">
                    <Stat icon={LuTrophy} iconClassName="text-xp" label={t("stats.level")}>
                        <span className="tabular font-semibold text-xp">{progress.level}</span>
                    </Stat>
                    <Stat icon={LuSparkles} iconClassName="text-primary-ink" label={t("stats.experience")}>
                        <span className="tabular font-semibold">{progress.exp.toLocaleString(locale)}</span>
                        <span className="ml-1 text-xs font-medium text-muted-foreground">EXP</span>
                    </Stat>
                    <Stat icon={LuCircleCheck} iconClassName="text-success" label={t("public.coursesCompleted")}>
                        <span className="tabular font-semibold">{completed}</span>
                    </Stat>
                    <Stat icon={LuCode} iconClassName="text-info" label={t("public.challengesSolved")}>
                        <span className="tabular font-semibold">{Number(profile.challengesPassed) || 0}</span>
                    </Stat>
                </dl>
                <div className="border-t bg-card px-4 py-3">
                    <ExpProgress user={profile} />
                </div>
            </div>

            {profile.ranks ? (
                <RankSummary ranks={profile.ranks} headingId="public-ranks-heading" />
            ) : null}

            {profile.showLearning ? (
                <div className="grid gap-6 lg:grid-cols-3">
                    <section aria-labelledby="public-courses-heading" className="flex min-w-0 flex-col gap-3 lg:col-span-2">
                        <div className="flex min-h-8 items-center justify-between gap-3">
                            <h2 id="public-courses-heading" className="text-base font-semibold text-foreground">{t("public.courses")}</h2>
                            <span className="text-xs text-muted-foreground tabular">
                                {t("public.summary", { inProgress, completed })}
                            </span>
                        </div>
                        {courses.length > 0 ? (
                            <div className="overflow-hidden rounded-lg border bg-card">
                                <CourseList status="in_progress" courses={courses} total={courses.length} />
                            </div>
                        ) : (
                            <p className="rounded-lg border border-dashed px-4 py-6 text-center text-sm text-muted-foreground">
                                {t("public.noCourses")}
                            </p>
                        )}
                    </section>
                    {languages.length > 0 ? (
                        <section aria-labelledby="public-languages-heading" className="flex min-w-0 flex-col gap-3">
                            <div className="flex min-h-8 items-center">
                                <h2 id="public-languages-heading" className="text-base font-semibold text-foreground">{t("languages")}</h2>
                            </div>
                            <LanguageList languages={languages} />
                        </section>
                    ) : null}
                </div>
            ) : (
                <p className="flex items-center gap-2 text-sm text-muted-foreground">
                    <LuEyeOff className="size-4 shrink-0" aria-hidden="true" />
                    {t("public.private", { name: displayName })}
                </p>
            )}
        </div>
    );
}

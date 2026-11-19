'use client'

import { useState } from "react";
import { Link } from "@/i18n/navigation";
import { useQuery } from "@tanstack/react-query";
import { useSession } from "next-auth/react";
import { useTranslations } from "next-intl";

import { courseQueries } from "@/queries/course.query";
import { useCourseRate } from "@/mutations/course.mutation";
import { useApp } from "@/contexts/appContext";
import { ErrorReload } from "@/components/ui/error";
import { RatingStars } from "../ratingStars";

import { Button } from "@/components/shadcn/button";
import { Skeleton } from "@/components/shadcn/skeleton";

import { LuLoaderCircle, LuLogIn, LuStar } from "react-icons/lu";

// Why the learner cannot rate yet (data.reason) -> `course.ratings` key.
const REASON_KEY = {
    enroll: "reasonEnroll",
    progress: "reasonProgress",
};

function Average({ average, count }) {
    const t = useTranslations("course.ratings");
    const tRoot = useTranslations("course");
    if (!count) return <p className="text-sm text-muted-foreground">{t("none")}</p>;
    if (average == null) return <p className="text-sm text-muted-foreground">{t("notEnough")}</p>;
    return (
        <p className="flex items-center gap-1 text-sm font-medium text-foreground tabular" title={t("ratedOutOf", { rating: average.toFixed(1) })}>
            <LuStar className="size-3.5 text-xp fill-xp/20" aria-hidden="true" />
            <span className="sr-only">{tRoot("rating")}</span>
            {average.toFixed(1)}
            <span className="sr-only">{t("outOf")}</span>
        </p>
    );
}

// "At 20%: 4.1 · At 50%: 4.3 · Finished: 4.6", only milestones with enough ratings for an average.
function Breakdown({ breakdown = [] }) {
    const t = useTranslations("course.ratings");
    const shown = breakdown.filter((entry) => entry.average != null);
    if (shown.length === 0) return null;
    return (
        <p className="text-xs text-muted-foreground tabular">
            {shown.map((entry) => `${t(`milestone.${entry.milestone}`)}: ${entry.average.toFixed(1)}`).join(' · ')}
        </p>
    );
}

// The open milestone's vote: stars only select, Submit casts the one vote. Keyed by milestone, so the
// choice starts empty at each new milestone.
function VoteForm({ pending, onSubmit }) {
    const t = useTranslations("course.ratings");
    const [picked, setPicked] = useState(0);
    return (
        <>
            <RatingStars value={picked} onChange={setPicked} disabled={pending} />
            <Button type="button" size="sm" onClick={() => onSubmit(picked)} disabled={!picked || pending}>
                {pending && <LuLoaderCircle className="animate-spin" aria-hidden="true" />}
                {pending ? t("submitting") : t("submit")}
            </Button>
        </>
    );
}

/** The course average and the learner's own votes, kept apart from the discussion. */
export default function RatingSection({ courseId }) {
    const t = useTranslations("course.ratings");
    const { status } = useSession();
    const { showAlert: alert } = useApp();
    const { data, isLoading, isError, error, refetch } = useQuery(courseQueries.rating(courseId, status));
    const rate = useCourseRate();
    // Only for screen readers: the visible row already shows the vote.
    const [announcement, setAnnouncement] = useState('');

    // Cast optimistically: the milestone closes at once and reopens if the vote fails.
    const submit = (stars) => {
        setAnnouncement('');
        rate.mutate({ courseId, stars }, {
            onSuccess: () => setAnnouncement(t('submitted')),
            onError: (error) => alert(error?.status || 500, error?.message || t("saveError")),
        });
    };

    const count = Number(data?.count) || 0;
    const latest = data?.history?.at(-1)?.stars;

    return (
        <section id="ratings" aria-labelledby="course-ratings-heading" className="scroll-mt-16 space-y-3">
            <div className="flex items-baseline justify-between gap-2">
                <h2 id="course-ratings-heading" className="text-base font-semibold">{t("heading")}</h2>
                {data && count > 0 && (
                    <span className="text-xs text-muted-foreground tabular">
                        {t('count', { count })}
                    </span>
                )}
            </div>

            <div className="flex flex-col gap-3 rounded-lg border bg-card px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between">
                {isError ? (
                    <ErrorReload data={error} refetch={() => refetch()} />
                ) : isLoading || !data ? (
                    <div className="contents" role="status" aria-label={t("loading")}>
                        <Skeleton className="h-5 w-24" />
                        <Skeleton className="h-7 w-40" />
                    </div>
                ) : (
                    <>
                        <div className="flex flex-col gap-0.5">
                            <Average average={data.average} count={count} />
                            <Breakdown breakdown={data.breakdown} />
                        </div>

                        {data.reason === 'signin' ? (
                            <Button asChild variant="outline" size="sm" className="self-start sm:self-auto">
                                <Link href="/auth"><LuLogIn />{t("signIn")}</Link>
                            </Button>
                        ) : data.reason === 'enroll' || data.reason === 'progress' ? (
                            <p className="text-sm text-muted-foreground">{t(REASON_KEY[data.reason])}</p>
                        ) : (
                            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 sm:shrink-0">
                                <span className="text-xs text-muted-foreground">{t("yourRating")}</span>
                                {data.milestone ? (
                                    <VoteForm key={data.milestone} pending={rate.isPending} onSubmit={submit} />
                                ) : (
                                    // Votes are final: only the latest one is shown, never editable.
                                    <span className="flex items-center gap-1 text-sm font-medium text-foreground tabular" title={t("stars", { stars: latest })}>
                                        <LuStar className="size-3.5 text-xp fill-xp/20" aria-hidden="true" />
                                        {latest}
                                        <span className="sr-only">{t("outOf")}</span>
                                    </span>
                                )}
                            </div>
                        )}
                    </>
                )}
            </div>
            <span className="sr-only" aria-live="polite">{announcement}</span>
        </section>
    );
}

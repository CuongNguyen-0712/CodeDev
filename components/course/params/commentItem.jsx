import { memo, useMemo } from "react";
import { useSession } from 'next-auth/react';
import { useFormatter, useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";

import { useCourseVotingComment } from "@/mutations/course.mutation";
import { cn } from "@/lib/utils";
import { useApp } from "@/contexts/appContext";

import { Avatar, AvatarFallback, AvatarImage } from "@/components/shadcn/avatar";
import { AuthorStars } from "../ratingStars";

import { LuThumbsDown, LuThumbsUp } from "react-icons/lu";

// `t` is the course.comments translator, `format` the active locale's formatter.
const formatDate = (t, format, str) => {
    if (!str) return t('time.recently');
    const now = new Date();
    const date = new Date(str);
    const diffInSeconds = Math.floor((now - date) / 1000);

    if (diffInSeconds < 10) {
        return t('time.justNow');
    } else if (diffInSeconds < 60) {
        return t('time.seconds', { count: diffInSeconds });
    } else if (diffInSeconds < 3600) {
        return t('time.minutes', { count: Math.floor(diffInSeconds / 60) });
    } else if (diffInSeconds < 86400) {
        return t('time.hours', { count: Math.floor(diffInSeconds / 3600) });
    } else {
        const days = Math.floor(diffInSeconds / 86400);
        if (days > 30) {
            return format.dateTime(date);
        }
        return t('time.days', { count: days });
    }
};


const CommentItem = ({ data, courseId }) => {
    const t = useTranslations("course.comments");
    const format = useFormatter();
    const { data: session } = useSession();
    const useVoting = useCourseVotingComment();
    const { showAlert } = useApp();

    const formattedDate = useMemo(() => formatDate(t, format, data.created_at), [t, format, data.created_at]);

    const isUp = data.vote === 'upvote';
    const isDown = data.vote === 'downvote';
    const upvotes = Number(data.upvotes) || 0;

    // Clicking the vote already given takes it back; the other one replaces it.
    const vote = (kind) => {
        if (!session || useVoting.isPending) return;
        useVoting.mutate(
            { commentId: data.id, courseId, vote: data.vote === kind ? null : kind },
            { onError: () => showAlert(500, t("voteError")) }
        );
    };
    const signInHint = !session ? t("signInToVote") : undefined;
    const voteButton = "inline-flex h-8 items-center justify-center gap-1.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:relative focus-visible:z-10 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:pointer-events-none [&>svg]:size-4 [&>svg]:transition-transform active:[&>svg]:scale-90";

    const username = data.username || t('anonymous');

    const identity = (
        <>
            <Avatar className="size-8">
                <AvatarImage src={data.avatar || undefined} alt="" />
                <AvatarFallback className="bg-primary-soft text-xs font-semibold text-primary-soft-foreground">
                    {username.charAt(0).toUpperCase()}
                </AvatarFallback>
            </Avatar>
            <span className="truncate text-sm font-semibold text-foreground group-hover/user:underline group-hover/user:underline-offset-4">
                {username}
            </span>
        </>
    );

    return (
        <article className="flex flex-col gap-2 px-4 py-3.5">
            <header className="flex min-w-0 items-center gap-2.5">
                {data.showProfile && data.username ? (
                    <Link
                        href={`/profile/${encodeURIComponent(data.username)}`}
                        aria-label={t("viewProfile", { name: username })}
                        className="group/user flex min-w-0 items-center gap-2.5 rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                    >
                        {identity}
                    </Link>
                ) : (
                    <span className="flex min-w-0 items-center gap-2.5">{identity}</span>
                )}
                <AuthorStars stars={data.rating} />
                <span aria-hidden="true" className="text-muted-foreground">&middot;</span>
                <time
                    dateTime={data.created_at || undefined}
                    className="shrink-0 text-xs text-muted-foreground"
                    title={data.created_at ? format.dateTime(new Date(data.created_at), { dateStyle: 'medium', timeStyle: 'short' }) : undefined}
                >
                    {formattedDate}
                </time>
            </header>

            <p className="pl-[42px] text-sm leading-relaxed break-words whitespace-pre-line text-foreground">
                {data.comment}
            </p>

            {/* Up shows how many found the comment helpful; down only records the learner's view, with no
                count, so a comment is never shamed by a number. Both move at once (optimistic) and go back
                if the server refuses. */}
            <div className="pl-[42px]">
                <div role="group" aria-label={t("rateComment")} title={signInHint} className="inline-flex items-center overflow-hidden rounded-full border border-border bg-background">
                    <button
                        type="button"
                        onClick={() => vote('upvote')}
                        disabled={!session}
                        aria-pressed={isUp}
                        aria-label={t("helpful", { count: upvotes })}
                        className={cn(voteButton, "pr-2.5 pl-3", isUp && "bg-primary-soft text-primary-ink hover:bg-primary-soft hover:text-primary-ink")}
                    >
                        <LuThumbsUp className={cn(isUp && "fill-current")} aria-hidden="true" />
                        <span className="tabular-nums">{upvotes}</span>
                    </button>
                    <span aria-hidden="true" className="h-4 w-px bg-border" />
                    <button
                        type="button"
                        onClick={() => vote('downvote')}
                        disabled={!session}
                        aria-pressed={isDown}
                        aria-label={t("notHelpful")}
                        className={cn(voteButton, "w-9", isDown && "bg-destructive-soft text-destructive hover:bg-destructive-soft hover:text-destructive")}
                    >
                        <LuThumbsDown className={cn(isDown && "fill-current")} aria-hidden="true" />
                    </button>
                </div>
            </div>
        </article>
    );
};

export default memo(CommentItem);

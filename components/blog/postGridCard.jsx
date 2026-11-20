"use client";

import { useTranslations } from "next-intl";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@/i18n/navigation";

import { Badge } from "@/components/shadcn/badge";
import { AuthorAvatar } from "@/components/blog/postMeta";
import PostCover from "@/components/blog/postCover";
import { useMajorLabel } from "@/components/blog/majorLabel";
import { TAG_BADGE } from "@/components/blog/shared";
import { blogHref } from "@/lib/blog/filters.mjs";
import { majorClass } from "@/lib/blog/majors.mjs";
import { cn } from "@/lib/utils";
import { blogQueries } from "@/queries/blog.query";

import { LuArrowUpRight, LuHeart, LuMessageCircle } from "react-icons/lu";

export const CARD_FOCUS = "has-[[data-card-link]:focus-visible]:ring-[3px] has-[[data-card-link]:focus-visible]:ring-ring/50";
// The feed's card surface (grid card and featured post): only the border changes on hover, no lift, no shadow.
export const CARD_SURFACE = "group/card relative overflow-hidden rounded-xl border bg-card transition-colors hover:border-primary-border";
export const CARD_TITLE_LINK = "outline-none after:absolute after:inset-0";
// A 40px tap area around a small inline link, without moving the text around it.
const HIT_40 = "after:absolute after:-inset-x-1 after:-inset-y-3";

/** A topic badge in its major's colours, linking to the feed filtered on it. */
export function MajorBadge({ tag, className }) {
    const label = useMajorLabel();
    return (
        <Badge asChild variant="muted" className={cn(TAG_BADGE, "border-transparent underline-offset-4 hover:underline", majorClass(tag), className)}>
            <Link href={blogHref({ tag })}>{label(tag)}</Link>
        </Badge>
    );
}

/** The post page's topic chip. */
export function TopicChip({ tag }) {
    return <MajorBadge tag={tag} className="relative z-10 self-start" />;
}

/** The quiet eyebrow above a card title: an optional lead, the topic (a filter link above the stretched title link), then the read time. */
export function CardMeta({ post, lead }) {
    const t = useTranslations("blog.feed");
    const label = useMajorLabel();
    const topic = post.tags?.[0];
    return (
        <p className="flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground">
            {lead}
            {lead && <span aria-hidden="true">·</span>}
            {topic && (
                <>
                    <Link href={blogHref({ tag: topic })} className={cn("relative z-10 rounded-sm px-1.5 py-0.5 font-medium underline-offset-4 hover:underline", majorClass(topic), HIT_40)}>{label(topic)}</Link>
                    <span aria-hidden="true">·</span>
                </>
            )}
            <span className="tabular-nums">{t("readTime", { minutes: post.readingMinutes })}</span>
        </p>
    );
}

/** The card footer: avatar, author and live counts; `arrow` adds the decorative corner icon (from `sm`). */
export function AuthorRow({ post, pageIds, arrow = false, className }) {
    const t = useTranslations("blog.feed");
    const { data } = useQuery(blogQueries.feedState(pageIds ?? [post.id]));
    const likes = data?.counts?.[post.id]?.likeCount ?? post.likeCount ?? 0;
    const comments = data?.counts?.[post.id]?.commentCount ?? post.commentCount ?? 0;
    return (
        <div className={cn("mt-auto flex items-center gap-2 border-t pt-3 text-sm text-muted-foreground", className)}>
            <AuthorAvatar author={post.author} />
            <Link href={`/profile/${post.author.id}`} className="relative z-10 min-w-0 truncate font-medium text-foreground underline-offset-4 after:absolute after:inset-x-0 after:-inset-y-2.5 hover:underline">
                {post.author.username}
            </Link>
            <span className="ml-auto flex shrink-0 items-center gap-1.5 text-xs whitespace-nowrap tabular-nums">
                <LuHeart aria-hidden="true" className="size-3.5" />{likes}<span className="sr-only">{t("likes")}</span>
                <LuMessageCircle aria-hidden="true" className="ml-1 size-3.5" />{comments}<span className="sr-only">{t("comments")}</span>
                {arrow && <LuArrowUpRight aria-hidden="true" className="ml-1 size-4 transition-colors group-hover/card:text-primary-ink max-sm:hidden" />}
            </span>
        </div>
    );
}

/**
 * A grid post. Below `sm` (and at every width when `compact`) a row: text on the left, a small 4:3 cover on the right
 * (none for a post without an image), and the author row under both at the card's full width.
 * From `sm` a card with the 16:9 cover edge to edge on top.
 * The title link stretches over the card; topic and author links sit above it. `as` is the title's heading tag.
 */
export default function PostGridCard({ post, pageIds, as: Heading = "h2", compact = false }) {
    // From sm the full card; a compact card keeps the phone row at every width.
    const wide = (classes) => (compact ? null : classes);
    const showCover = post.cover || !compact;
    return (
        <article className={cn(CARD_SURFACE, "flex h-full flex-col gap-3 p-4", wide("sm:gap-0 sm:p-0"), CARD_FOCUS)}>
            <div className={cn("flex flex-row-reverse items-start gap-3", wide("sm:flex-1 sm:flex-col sm:items-stretch sm:gap-0"))}>
                {showCover && (
                    <PostCover
                        post={post}
                        className={cn("w-24 shrink-0 rounded-lg", compact ? "aspect-[4/3]" : "max-sm:aspect-[4/3] sm:w-full sm:rounded-none", !post.cover && "max-sm:hidden")}
                        sizes={compact ? "96px" : "(min-width: 768px) 50vw, (min-width: 640px) 100vw, 96px"}
                    />
                )}
                <div className={cn("flex min-w-0 flex-1 flex-col gap-2", wide("sm:px-5 sm:pt-5 sm:pb-2"))}>
                    <CardMeta post={post} />
                    <Heading className={cn("line-clamp-3 text-base leading-snug font-semibold tracking-tight text-balance text-foreground transition-colors group-hover/card:text-primary-ink", wide("sm:line-clamp-2 sm:text-lg"))}>
                        <Link href={`/blog/${post.slug}`} data-card-link="" className={CARD_TITLE_LINK}>
                            {post.title}
                        </Link>
                    </Heading>
                    {post.excerpt && !compact && <p className="line-clamp-2 text-sm leading-relaxed text-muted-foreground max-sm:hidden">{post.excerpt}</p>}
                </div>
            </div>
            <AuthorRow post={post} pageIds={pageIds} arrow={!compact} className={compact ? "border-t-0 pt-0" : "max-sm:border-t-0 max-sm:pt-0 sm:mx-5 sm:mb-5"} />
        </article>
    );
}

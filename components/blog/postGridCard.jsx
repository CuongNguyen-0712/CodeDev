"use client";

import { useTranslations } from "next-intl";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@/i18n/navigation";

import { Badge } from "@/components/shadcn/badge";
import { AuthorAvatar } from "@/components/blog/postMeta";
import PostCover from "@/components/blog/postCover";
import { TAG_BADGE } from "@/components/blog/shared";
import { blogHref } from "@/lib/blog/filters.mjs";
import { cn } from "@/lib/utils";
import { blogQueries } from "@/queries/blog.query";

import { LuArrowUpRight, LuHeart, LuMessageCircle } from "react-icons/lu";

export const CARD_FOCUS = "has-[[data-card-link]:focus-visible]:ring-[3px] has-[[data-card-link]:focus-visible]:ring-ring/50";
// The feed's card surface (grid card and featured post): only the border changes on hover, no lift, no shadow.
export const CARD_SURFACE = "group/card relative overflow-hidden rounded-xl border bg-card transition-colors hover:border-primary-border";
export const CARD_TITLE_LINK = "outline-none after:absolute after:inset-0";
// A 40px tap area around a small inline link, without moving the text around it.
const HIT_40 = "after:absolute after:-inset-x-1 after:-inset-y-3";

/** The post page's topic chip. */
export function TopicChip({ tag }) {
    return (
        <Badge asChild variant="outline" className={cn(TAG_BADGE, "relative z-10 self-start")}>
            <Link href={blogHref({ tag })}>{tag}</Link>
        </Badge>
    );
}

/** The quiet eyebrow above a card title: an optional lead, the topic (a filter link above the stretched title link), then the read time. */
export function CardMeta({ post, lead }) {
    const t = useTranslations("blog.feed");
    const topic = post.tags?.[0];
    return (
        <p className="flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground">
            {lead}
            {lead && <span aria-hidden="true">·</span>}
            {topic && (
                <>
                    <Link href={blogHref({ tag: topic })} className={cn("relative z-10 font-medium text-primary-ink underline-offset-4 hover:underline", HIT_40)}>{topic}</Link>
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
 * A grid post. Below `sm` a compact row: text on the left, a small 4:3 cover on the right, and no cover at all
 * for a post without an image. From `sm` a card with the 16:9 cover edge to edge on top.
 * The title link stretches over the card; topic and author links sit above it. `as` is the title's heading tag.
 */
export default function PostGridCard({ post, pageIds, as: Heading = "h2" }) {
    return (
        <article className={cn(CARD_SURFACE, "flex h-full flex-row-reverse items-start gap-3 p-4 sm:flex-col sm:items-stretch sm:gap-0 sm:p-0", CARD_FOCUS)}>
            <PostCover
                post={post}
                className={cn("w-24 shrink-0 rounded-lg max-sm:aspect-[4/3] sm:w-full sm:rounded-none", !post.cover && "max-sm:hidden")}
                sizes="(min-width: 768px) 50vw, (min-width: 640px) 100vw, 96px"
            />
            <div className="flex min-w-0 flex-1 flex-col gap-2 self-stretch sm:p-5">
                <CardMeta post={post} />
                <Heading className="line-clamp-3 text-base leading-snug font-semibold tracking-tight text-balance text-foreground transition-colors group-hover/card:text-primary-ink sm:line-clamp-2 sm:text-lg">
                    <Link href={`/blog/${post.slug}`} data-card-link="" className={CARD_TITLE_LINK}>
                        {post.title}
                    </Link>
                </Heading>
                {post.excerpt && <p className="line-clamp-2 text-sm leading-relaxed text-muted-foreground max-sm:hidden">{post.excerpt}</p>}
                <AuthorRow post={post} pageIds={pageIds} arrow className="max-sm:border-t-0 max-sm:pt-1" />
            </div>
        </article>
    );
}

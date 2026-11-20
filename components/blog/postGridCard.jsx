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

export function TopicChip({ tag }) {
    return (
        <Badge asChild variant="outline" className={cn(TAG_BADGE, "relative z-10 self-start")}>
            <Link href={blogHref({ tag })}>{tag}</Link>
        </Badge>
    );
}

/** Avatar, author, read time and live counts; `arrow` adds the decorative corner icon. */
export function AuthorRow({ post, pageIds, arrow = false }) {
    const t = useTranslations("blog.feed");
    const { data } = useQuery(blogQueries.feedState(pageIds ?? [post.id]));
    const likes = data?.counts?.[post.id]?.likeCount ?? post.likeCount ?? 0;
    const comments = data?.counts?.[post.id]?.commentCount ?? post.commentCount ?? 0;
    return (
        <div className="mt-auto flex items-center gap-2 pt-1 text-sm text-muted-foreground">
            <AuthorAvatar author={post.author} />
            <div className="flex min-w-0 flex-col">
                <Link href={`/profile/${post.author.id}`} className="relative z-10 self-start max-w-full truncate font-medium text-foreground underline-offset-4 hover:underline">
                    {post.author.username}
                </Link>
                <span className="flex items-center gap-1.5 text-xs whitespace-nowrap tabular-nums">
                    {t("readTime", { minutes: post.readingMinutes })}
                    <span aria-hidden="true">·</span>
                    <LuHeart aria-hidden="true" className="size-3.5" />{likes}<span className="sr-only">{t("likes")}</span>
                    <LuMessageCircle aria-hidden="true" className="size-3.5" />{comments}<span className="sr-only">{t("comments")}</span>
                </span>
            </div>
            {arrow && <LuArrowUpRight aria-hidden="true" className="ml-auto size-4 shrink-0" />}
        </div>
    );
}

/** A grid post: no frame, no action bar. The title link stretches over the card; author and topic sit above it. `as` is the title's heading tag. */
export default function PostGridCard({ post, pageIds, as: Heading = "h2" }) {
    return (
        <article className={cn("group/card relative flex flex-col gap-3 rounded-xl", CARD_FOCUS)}>
            <PostCover post={post} sizes="(min-width: 768px) 50vw, 100vw" />
            {post.tags?.[0] && <TopicChip tag={post.tags[0]} />}
            <Heading className="line-clamp-2 text-lg leading-snug font-semibold tracking-tight text-balance text-foreground">
                <Link href={`/blog/${post.slug}`} data-card-link="" className="underline-offset-4 outline-none after:absolute after:inset-0 hover:underline">
                    {post.title}
                </Link>
            </Heading>
            {post.excerpt && <p className="line-clamp-2 text-[0.9375rem] leading-relaxed text-muted-foreground">{post.excerpt}</p>}
            <AuthorRow post={post} pageIds={pageIds} arrow />
        </article>
    );
}

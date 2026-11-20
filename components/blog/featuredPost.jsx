"use client";

import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";

import { Badge } from "@/components/shadcn/badge";
import { AuthorRow, CARD_FOCUS } from "@/components/blog/postGridCard";
import PostCover from "@/components/blog/postCover";
import { TAG_BADGE } from "@/components/blog/shared";
import { cn } from "@/lib/utils";

/** The post of the week: image left and text right from `md`, stacked below. Same frameless rules as the grid card. */
export default function FeaturedPost({ post, pageIds }) {
    const t = useTranslations("blog.feed");
    return (
        <article className={cn("group/card relative grid gap-4 rounded-xl md:grid-cols-2 md:items-center md:gap-8", CARD_FOCUS)}>
            <PostCover post={post} priority sizes="(min-width: 768px) 50vw, 100vw" />
            <div className="flex flex-col gap-3">
                <Badge variant="secondary" className={cn(TAG_BADGE, "self-start")}>{t("featured")}</Badge>
                <h2 className="text-2xl leading-tight font-semibold tracking-tight text-balance text-foreground sm:text-3xl">
                    <Link href={`/blog/${post.slug}`} data-card-link="" className="underline-offset-4 outline-none after:absolute after:inset-0 hover:underline">
                        {post.title}
                    </Link>
                </h2>
                {post.excerpt && <p className="line-clamp-3 text-base leading-relaxed text-muted-foreground">{post.excerpt}</p>}
                <AuthorRow post={post} pageIds={pageIds} />
            </div>
        </article>
    );
}

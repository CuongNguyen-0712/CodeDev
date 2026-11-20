"use client";

import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";

import { AuthorRow, CARD_FOCUS, CARD_SURFACE, CARD_TITLE_LINK, CardMeta } from "@/components/blog/postGridCard";
import PostCover from "@/components/blog/postCover";
import { cn } from "@/lib/utils";

import { LuStar } from "react-icons/lu";

/** The post of the week: the grid card's surface, cover edge to edge on the left from `md`, stacked below (a shorter 2:1 on a phone). */
export default function FeaturedPost({ post, pageIds }) {
    const t = useTranslations("blog.feed");
    const lead = (
        <span className="inline-flex items-center gap-1 font-medium text-primary-ink">
            <LuStar aria-hidden="true" className="size-3.5" />
            {t("featured")}
        </span>
    );
    return (
        <article className={cn(CARD_SURFACE, "grid md:grid-cols-[1.25fr_1fr]", CARD_FOCUS)}>
            <PostCover post={post} priority className="rounded-none max-sm:aspect-[2/1] md:aspect-auto md:h-full md:min-h-72" sizes="(min-width: 768px) 55vw, 100vw" />
            <div className="flex flex-col gap-3 p-5 sm:p-6 md:p-8">
                <CardMeta post={post} lead={lead} />
                <h2 className="text-2xl leading-tight font-semibold tracking-tight text-balance text-foreground transition-colors group-hover/card:text-primary-ink sm:text-3xl lg:text-4xl">
                    <Link href={`/blog/${post.slug}`} data-card-link="" className={CARD_TITLE_LINK}>
                        {post.title}
                    </Link>
                </h2>
                {post.excerpt && <p className="line-clamp-3 text-base leading-relaxed text-muted-foreground">{post.excerpt}</p>}
                <AuthorRow post={post} pageIds={pageIds} />
            </div>
        </article>
    );
}

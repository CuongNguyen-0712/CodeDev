import { useLocale, useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";

import { Avatar, AvatarFallback, AvatarImage } from "@/components/shadcn/avatar";
import { cn } from "@/lib/utils";
import { formatPostDate } from "@/components/blog/shared";

export function AuthorAvatar({ author, size = "sm" }) {
    return (
        <Avatar size={size}>
            <AvatarImage src={author.image || undefined} alt="" />
            <AvatarFallback className="bg-primary-soft text-xs font-semibold text-primary-soft-foreground">
                {author.username.slice(0, 1).toUpperCase()}
            </AvatarFallback>
        </Avatar>
    );
}

/** Author, date and reading time on one line; each part keeps its words together when the line wraps. */
export function PostMeta({ post, linkAuthor = false, className }) {
    const t = useTranslations("blog.feed");
    const locale = useLocale();
    return (
        <div className={cn("flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground", className)}>
            <AuthorAvatar author={post.author} />
            {linkAuthor ? (
                <Link href={`/profile/${post.author.id}`} className="relative z-10 font-medium text-foreground underline-offset-4 after:absolute after:inset-x-0 after:-inset-y-2.5 hover:underline">
                    {post.author.username}
                </Link>
            ) : (
                <span className="font-medium text-foreground">{post.author.username}</span>
            )}
            <span aria-hidden="true">·</span>
            <time className="whitespace-nowrap" dateTime={new Date(post.publishedAt).toISOString()}>{formatPostDate(post.publishedAt, locale)}</time>
            <span aria-hidden="true">·</span>
            <span className="whitespace-nowrap">{t("readingTime", { minutes: post.readingMinutes })}</span>
        </div>
    );
}

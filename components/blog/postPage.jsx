import { useLocale, useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";

import BlogMarkdown from "@/components/blog/markdown";
import PostActions from "@/components/blog/postActions";
import PostComments from "@/components/blog/postComments";
import PostCover from "@/components/blog/postCover";
import { useMajorLabel } from "@/components/blog/majorLabel";
import PostGridCard, { MajorBadge, TopicChip } from "@/components/blog/postGridCard";
import { AuthorAvatar, PostMeta } from "@/components/blog/postMeta";
import ReadingToc from "@/components/blog/readingToc";
import { RAIL_LABEL, READING_PROSE, formatPostDate } from "@/components/blog/shared";
import { ShareLinks } from "@/components/blog/sharePostButton";

import { blogPostingJsonLd } from "@/lib/blog/jsonLd.mjs";
import { siteOrigin } from "@/lib/siteUrl";
import { mediaOrigins } from "@/lib/media/mediaOrigins.mjs";

import { LuCalendar } from "react-icons/lu";

function Tags({ tags }) {
    return (
        <ul className="flex list-none flex-wrap gap-x-1.5 gap-y-3 p-0">
            {tags.map((tag) => (
                <li key={tag}>
                    <MajorBadge tag={tag} />
                </li>
            ))}
        </ul>
    );
}

function RailSection({ label, children }) {
    return (
        <div className="flex flex-col gap-2">
            <h2 className={RAIL_LABEL}>{label}</h2>
            {children}
        </div>
    );
}

/** `headings` (h2/h3 with ids) and `related` (other published posts) come from the page. */
export default function PostPage({ post, headings = [], related = [] }) {
    const t = useTranslations("blog.page");
    const tf = useTranslations("blog.feed");
    const label = useMajorLabel();
    const locale = useLocale();
    const jsonLd = blogPostingJsonLd(post, siteOrigin());
    const topic = post.tags?.[0];
    // The first tag is already the chip above the title; the topic lists show the rest.
    const tags = post.tags?.slice(1) ?? [];
    const url = `${siteOrigin()}/blog/${post.slug}`;
    const relatedIds = related.map((item) => item.id);

    return (
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 pt-6 pb-10 sm:px-6 lg:pt-10">
            <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd }} />
            <article className="flex flex-col gap-8">
                <header className="flex max-w-3xl flex-col items-start gap-4">
                    {topic && <TopicChip tag={topic} />}
                    <h1 className="text-[1.75rem] leading-tight font-semibold tracking-tight text-balance text-foreground sm:text-4xl lg:text-[2.75rem]">
                        {post.title}
                    </h1>
                    {post.excerpt && <p className="text-lg leading-relaxed text-muted-foreground">{post.excerpt}</p>}
                </header>

                <div className="flex flex-col gap-8 lg:grid lg:grid-cols-[15rem_minmax(0,40rem)] lg:gap-x-12">
                    {/* No scrollbar of its own: only a long contents list scrolls, inside ReadingToc. */}
                    <aside className="hidden self-start lg:sticky lg:top-20 lg:flex lg:flex-col lg:gap-5">
                        <RailSection label={t("author")}>
                            <div className="flex items-center gap-3">
                                <AuthorAvatar author={post.author} size="lg" />
                                <div className="flex min-w-0 flex-col text-sm">
                                    <Link href={`/profile/${post.author.id}`} className="truncate font-semibold text-foreground underline-offset-4 hover:underline">
                                        {post.author.username}
                                    </Link>
                                    <span className="text-muted-foreground">{t("posts", { count: post.author.posts ?? 0 })}</span>
                                </div>
                            </div>
                        </RailSection>
                        <RailSection label={t("published")}>
                            <p className="flex flex-wrap items-center gap-x-1.5 text-sm text-muted-foreground">
                                <LuCalendar aria-hidden="true" className="size-4 shrink-0" />
                                <time dateTime={new Date(post.publishedAt).toISOString()}>{formatPostDate(post.publishedAt, locale)}</time>
                                <span aria-hidden="true">·</span>
                                <span>{tf("readingTime", { minutes: post.readingMinutes })}</span>
                            </p>
                        </RailSection>
                        <ReadingToc headings={headings} variant="rail" />
                        <RailSection label={t("share")}>
                            <ShareLinks slug={post.slug} title={post.title} url={url} />
                        </RailSection>
                        {tags.length > 0 && (
                            <RailSection label={t("tags")}>
                                <Tags tags={tags} />
                            </RailSection>
                        )}
                    </aside>

                    <div className="flex min-w-0 flex-col gap-8">
                        <PostMeta post={post} linkAuthor className="lg:hidden" />
                        {post.cover && <PostCover post={post} priority sizes="(min-width: 1024px) 40rem, 100vw" />}
                        {/* The sticky contents bar (below lg) stays within this box: it leaves with the body, before the bar and comments. */}
                        <div className="flex flex-col gap-6">
                            <ReadingToc headings={headings} variant="collapsible" />
                            <div data-post-body="">
                                <BlogMarkdown body={post.body} origins={mediaOrigins()} className={READING_PROSE} skipImage={post.cover} />
                            </div>
                        </div>
                        {tags.length > 0 && <div className="lg:hidden"><Tags tags={tags} /></div>}
                        <PostActions postId={post.id} slug={post.slug} title={post.title} likeCount={post.likeCount ?? 0} commentCount={post.commentCount ?? 0} />
                        <PostComments postId={post.id} slug={post.slug} initialCount={post.commentCount ?? 0} />
                    </div>
                </div>
            </article>

            {related.length > 0 && (
                <section aria-labelledby="related-heading" className="@container flex min-w-0 flex-col gap-4 pt-4">
                    <h2 id="related-heading" className="text-xl font-semibold tracking-tight text-foreground">
                        {topic ? t("moreAbout", { topic: label(topic) }) : t("morePosts")}
                    </h2>
                    {/* One post is a compact row on the page's measure, not half of an empty two-column row. */}
                    <div className={related.length > 1 ? "grid gap-3 sm:gap-6 @xl:grid-cols-2" : "grid max-w-3xl"}>
                        {related.map((item) => <PostGridCard key={item.id} post={item} pageIds={relatedIds} as="h3" compact={related.length === 1} />)}
                    </div>
                </section>
            )}
        </div>
    );
}

import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";

import { SignedIn } from "@/components/auth/signedIn";
import BlogFilters from "@/components/blog/blogFilters";
import { FeedColumn, FeedTransition } from "@/components/blog/feedTransition";
import FeaturedPost from "@/components/blog/featuredPost";
import { useMajorLabel } from "@/components/blog/majorLabel";
import { LoadMoreButton, LoadMoreItems } from "@/components/blog/loadMore";
import PostGridCard from "@/components/blog/postGridCard";
import { Button } from "@/components/shadcn/button";
import { Skeleton } from "@/components/shadcn/skeleton";
import {
    Empty,
    EmptyContent,
    EmptyDescription,
    EmptyHeader,
    EmptyMedia,
    EmptyTitle,
} from "@/components/shadcn/empty";

import { blogHref } from "@/lib/blog/filters.mjs";
import { MAJOR_SLUGS } from "@/lib/blog/majors.mjs";

import { LuLibrary, LuNewspaper, LuPenLine, LuSearchX } from "react-icons/lu";

// The page frame, shared by the feed and its loading state so the skeleton lines up with it.
const FRAME = "mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 pt-6 pb-10 sm:px-6 lg:pt-10";
const COLUMNS = "grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[11rem_minmax(0,1fr)] lg:gap-10";
// Two columns only when the feed column itself is 36rem wide, so an open app sidebar keeps narrow cards out.
const GRID = "grid list-none grid-cols-1 gap-3 p-0 sm:gap-6 @xl:grid-cols-2";

// The card's two shapes: a compact row below `sm`, the 16:9 card from it.
function GridCardSkeleton() {
    return (
        <div className="flex flex-col gap-3 overflow-hidden rounded-xl border bg-card p-4 sm:gap-0 sm:p-0">
            <div className="flex flex-row-reverse items-start gap-3 sm:flex-col sm:items-stretch sm:gap-0">
                <Skeleton className="aspect-[4/3] w-24 shrink-0 rounded-lg sm:aspect-video sm:w-full sm:rounded-none" />
                <div className="flex min-w-0 flex-1 flex-col gap-2 sm:px-5 sm:pt-5 sm:pb-2">
                    <Skeleton className="h-4 w-28" />
                    <Skeleton className="h-7 w-3/4" />
                    <div className="space-y-2 py-1 max-sm:hidden">
                        <Skeleton className="h-4 w-full" />
                        <Skeleton className="h-4 w-2/3" />
                    </div>
                </div>
            </div>
            <div className="sm:mx-5 sm:mb-5 sm:border-t sm:pt-3"><Skeleton className="h-6 w-40" /></div>
        </div>
    );
}

/** The feed while it loads: the same frame, header, rail and grid as `Blog`. */
export function BlogSkeleton() {
    const t = useTranslations("blog.feed");
    return (
        <div className={`${FRAME} [&>*]:![animation:none]`} role="status" aria-busy="true" aria-label={t("loading")}>
            <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
                <div className="space-y-2">
                    <Skeleton className="h-9 w-64 max-w-full sm:h-10" />
                    <Skeleton className="my-0.5 h-4 w-80 max-w-full" />
                </div>
            </div>
            <div className={COLUMNS}>
                <div className="flex flex-col gap-4">
                    <div className="flex gap-2">
                        <Skeleton className="h-9 flex-1 rounded-full" />
                        <Skeleton className="h-9 w-36 lg:hidden" />
                    </div>
                    <Skeleton className="hidden h-9 w-full lg:block" />
                    <div className="flex gap-2 overflow-hidden lg:flex-col">
                        {["w-20", "w-24", "w-16", "w-20"].map((width, index) => <Skeleton key={index} className={`h-8 shrink-0 rounded-full lg:rounded-sm ${width}`} />)}
                    </div>
                </div>
                <div className="@container flex min-w-0 flex-col gap-6 sm:gap-10">
                    <ul className={GRID}>
                        {[0, 1, 2, 3].map((key) => <li key={key}><GridCardSkeleton /></li>)}
                    </ul>
                </div>
            </div>
        </div>
    );
}

function NoPosts({ filters }) {
    const t = useTranslations("blog.feed");
    const label = useMajorLabel();
    const { tag, sort, q } = filters;
    const search = Boolean(q);
    return (
        <Empty className="border">
            <EmptyHeader>
                <EmptyMedia variant="icon">
                    {search ? <LuSearchX aria-hidden="true" /> : <LuNewspaper aria-hidden="true" />}
                </EmptyMedia>
                <EmptyTitle>
                    <h2 className="text-lg font-medium tracking-tight">
                        {search ? t("noResults", { q }) : tag ? t("noPostsTag", { tag: label(tag) }) : t("noPosts")}
                    </h2>
                </EmptyTitle>
                {!search && <EmptyDescription>{tag ? t("emptyTag") : t("empty")}</EmptyDescription>}
            </EmptyHeader>
            <EmptyContent className="flex-row flex-wrap justify-center">
                {search ? (
                    <Button asChild variant="outline">
                        <Link href={blogHref({ tag, sort })}>{t("clearSearch")}</Link>
                    </Button>
                ) : tag ? (
                    <Button asChild variant="outline">
                        <Link href={blogHref({ sort })}>{t("allPosts")}</Link>
                    </Button>
                ) : (
                    <>
                        <Button asChild>
                            <Link href="/blog/new">
                                <LuPenLine aria-hidden="true" />
                                {t("writeAPost")}
                            </Link>
                        </Button>
                        <Button asChild variant="outline">
                            <Link href="/course">
                                <LuLibrary aria-hidden="true" />
                                {t("browseCourses")}
                            </Link>
                        </Button>
                    </>
                )}
            </EmptyContent>
        </Empty>
    );
}

export default function Blog({ initial, filters, topics = [], featured: featuredPost = null }) {
    const t = useTranslations("blog.feed");
    const { tag, q } = filters;
    const featured = q ? null : featuredPost;
    // The featured post is shown above the grid, so it is not repeated in it.
    const items = (initial?.items || []).filter((post) => post.id !== featured?.id);
    const label = useMajorLabel();
    // The majors with their post counts ({ name, posts }); without counts when that list did not load.
    const tags = topics.length > 0 ? topics : MAJOR_SLUGS.map((name) => ({ name }));
    const pageIds = [...items.map((post) => post.id), ...(featured ? [featured.id] : [])];
    const moreKey = `${q || ""}|${tag || ""}|${filters.sort}`;
    const more = { filters, initialCursor: initial?.nextCursor, excludeIds: pageIds };

    return (
        <div className={FRAME}>
            <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
                <div className="space-y-2">
                    <h1 className="text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
                        {tag ? t("titleTag", { tag: label(tag) }) : t("heading")}
                    </h1>
                    <p className="max-w-[60ch] text-sm text-muted-foreground">{t("intro")}</p>
                </div>
                <SignedIn>
                    <div className="flex shrink-0 flex-wrap items-center gap-3">
                        <Button asChild>
                            <Link href="/blog/new">
                                <LuPenLine aria-hidden="true" />
                                {t("writeAPost")}
                            </Link>
                        </Button>
                        <Link href="/blog/me" className="text-sm font-medium text-primary-ink underline-offset-4 hover:underline lg:hidden">
                            {t("myPosts")}
                        </Link>
                    </div>
                </SignedIn>
            </header>

            <FeedTransition className={COLUMNS}>
                <BlogFilters filters={filters} topics={tags} />

                <FeedColumn filterKey={moreKey} className="@container flex min-w-0 flex-col gap-6 sm:gap-10">
                    {q && items.length > 0 && <p aria-live="polite" className="text-sm text-muted-foreground">{t("results", { q })}</p>}
                    {featured && <div data-feed-item="" style={{ "--enter-index": 0 }}><FeaturedPost post={featured} pageIds={pageIds} /></div>}
                    {items.length === 0 && !featured ? (
                        <NoPosts filters={filters} />
                    ) : (
                        <>
                            {(items.length > 0 || initial?.nextCursor) && (
                                <ul className={GRID}>
                                    {items.map((post, index) => <li key={post.id} data-feed-item="" style={{ "--enter-index": index + 1 }}><PostGridCard post={post} pageIds={pageIds} /></li>)}
                                    {/* Loaded pages join this list; keyed by the filters so a change starts from a fresh page list. */}
                                    <LoadMoreItems key={moreKey} {...more} />
                                </ul>
                            )}
                            <LoadMoreButton key={moreKey} {...more} />
                        </>
                    )}
                </FeedColumn>
            </FeedTransition>
        </div>
    );
}

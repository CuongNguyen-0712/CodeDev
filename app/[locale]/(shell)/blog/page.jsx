import { Suspense } from "react"
import { getTranslations } from "next-intl/server";

import Blog, { BlogSkeleton } from "@/components/blog/blog"

import { blogFilters } from "@/lib/blog/filters.mjs";
import { getBlogFeatured, getBlogPage, getBlogTopics } from "@/lib/cachedData";
import { blogService } from "@/services/blog.service";

export async function generateMetadata({ params }) {
    const { locale } = await params;
    const t = await getTranslations({ locale, namespace: "blog.meta" });
    return { title: t("title"), description: t("description") };
}

const EMPTY = { items: [], nextCursor: null };

// `searchParams` is runtime data: reading it inside <Suspense> keeps the shell prerendered; the
// list itself comes from the cached getters (a search is the one uncached read).
async function BlogList({ searchParams }) {
    // Only valid filters reach the getters, so arbitrary strings cannot fill the cache.
    const filters = blogFilters(await searchParams);
    const { tag, sort, q } = filters;
    // The featured post is for the unfiltered first page only (the page is page 1 by construction).
    const showFeatured = !q && !tag;

    // Errors are never cached: an outage shows the empty state instead of a 500.
    const [initial, topics, featured] = await Promise.all([
        (q ? blogService.listPublished({ tag, sort, q }) : getBlogPage(tag, sort)).catch((error) => {
            console.error("Failed to load blog posts:", error);
            return EMPTY;
        }),
        // Without topics the feed falls back to the tags of the posts it shows.
        getBlogTopics().catch((error) => {
            console.error("Failed to load blog topics:", error);
            return [];
        }),
        showFeatured ? getBlogFeatured().catch((error) => {
            console.error("Failed to load the featured post:", error);
            return null;
        }) : null,
    ]);

    return <Blog initial={initial} filters={filters} topics={topics} featured={featured} />;
}

export default function Page({ searchParams }) {
    return (
        <Suspense fallback={<BlogSkeleton />}>
            <BlogList searchParams={searchParams} />
        </Suspense>
    );
}

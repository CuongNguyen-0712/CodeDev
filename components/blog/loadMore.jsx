"use client";

import { useTranslations } from "next-intl";
import { useInfiniteQuery } from "@tanstack/react-query";

import PostGridCard from "@/components/blog/postGridCard";
import { Button } from "@/components/shadcn/button";
import { Spinner } from "@/components/shadcn/spinner";

import { blogQueries } from "@/queries/blog.query";
import { retryTransient } from "@/lib/queryTimes";

// Posts after the server-rendered first page. Items and button read the same query (same key), so they stay in step.
function useLoadMore(filters, initialCursor, excludeIds) {
    const query = useInfiniteQuery({ ...blogQueries.list(filters, initialCursor), retry: retryTransient });
    const pages = query.data?.pages || [];
    // The `top` cursor can repeat a post when likes change between pages: show each id once.
    const seen = new Set(excludeIds);
    const loaded = pages.map((page) => page.items.filter((post) => !seen.has(post.id) && seen.add(post.id)));
    return { query, loaded, count: loaded.flat().length, hasMore: !query.data || query.hasNextPage };
}

/** The loaded cards as `<li>`s, rendered inside the first page's grid list so the grid has no hole. */
export function LoadMoreItems({ filters, initialCursor, excludeIds = [] }) {
    const { loaded } = useLoadMore(filters, initialCursor, excludeIds);
    if (!initialCursor) return null;
    return loaded.flatMap((page) => {
        const pageIds = page.map((post) => post.id);
        return page.map((post) => <li key={post.id}><PostGridCard post={post} pageIds={pageIds} /></li>);
    });
}

/** The "Load more" button, its error and the end line, below the grid. */
export function LoadMoreButton({ filters, initialCursor, excludeIds = [] }) {
    const t = useTranslations("blog.loadMore");
    const { query, count, hasMore } = useLoadMore(filters, initialCursor, excludeIds);
    if (!initialCursor) return null;
    return (
        <>
            {query.isError && (
                <p role="alert" className="text-center text-sm text-destructive">{t("error")}</p>
            )}
            {hasMore && (
                <div className="flex justify-center pt-2">
                    <Button variant="outline" disabled={query.isFetching} onClick={() => query.fetchNextPage()}>
                        {query.isFetching && <Spinner />}
                        {query.isError ? t("retry") : t("more")}
                    </Button>
                </div>
            )}
            {!hasMore && count > 0 && (
                <p className="pt-2 text-center text-sm text-muted-foreground">{t("done")}</p>
            )}
        </>
    );
}

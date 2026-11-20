"use client";

import { useTranslations } from "next-intl";
import { useInfiniteQuery } from "@tanstack/react-query";

import PostGridCard from "@/components/blog/postGridCard";
import { Button } from "@/components/shadcn/button";
import { Spinner } from "@/components/shadcn/spinner";

import { blogQueries } from "@/queries/blog.query";
import { retryTransient } from "@/lib/queryTimes";

// Posts after the server-rendered first page, appended below it.
export default function LoadMore({ filters, initialCursor, excludeIds = [] }) {
    const t = useTranslations("blog.loadMore");
    const query = useInfiniteQuery({ ...blogQueries.list(filters, initialCursor), retry: retryTransient });

    const pages = query.data?.pages || [];
    // The `top` cursor can repeat a post when likes change between pages: show each id once.
    const seen = new Set(excludeIds);
    const loaded = pages.map((page) => page.items.filter((post) => !seen.has(post.id) && seen.add(post.id)));
    const items = loaded.flat();
    const hasMore = !query.data || query.hasNextPage;

    if (!initialCursor) return null;

    return (
        <>
            {items.length > 0 && (
                <ul className="grid list-none grid-cols-1 gap-x-6 gap-y-10 p-0 md:grid-cols-2">
                    {loaded.flatMap((page) => {
                        const pageIds = page.map((post) => post.id);
                        return page.map((post) => <li key={post.id}><PostGridCard post={post} pageIds={pageIds} /></li>);
                    })}
                </ul>
            )}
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
            {!hasMore && items.length > 0 && (
                <p className="pt-2 text-center text-sm text-muted-foreground">{t("done")}</p>
            )}
        </>
    );
}

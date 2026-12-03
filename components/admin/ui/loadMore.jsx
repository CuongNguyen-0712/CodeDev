'use client';

import { useState } from "react";

import { cn } from "@/lib/utils";
import { formatNumber } from "@/components/admin/ui/format";
import { Button } from "@/components/shadcn/button";

/** The footer of every admin list: "50 of 120" (or "50 shown" without a total) and a Load more button while more exist. */
export default function LoadMore({ shown, total, hasMore, loading = false, onMore, label = "Load more", className = "mt-4" }) {
    return (
        <div className={cn("flex flex-wrap items-center justify-center gap-3", className)}>
            <span className="text-sm text-muted-foreground tabular-nums">
                {typeof total === "number" ? `${formatNumber(shown)} of ${formatNumber(total)}` : `${formatNumber(shown)} shown`}
            </span>
            {hasMore && (
                <Button variant="outline" size="sm" onClick={onMore} disabled={loading}>
                    {loading ? "Loading…" : label}
                </Button>
            )}
        </div>
    );
}

/** Client-side paging for lists loaded whole (courses, catalog): `size` rows at a time, back to the first page when `rows` changes. */
export function useClientPage(rows, size = 50) {
    const [state, setState] = useState({ rows, count: size });
    // Reset during render (not in an effect) so a new filter never flashes the old page count.
    if (state.rows !== rows) setState({ rows, count: size });
    const count = state.rows === rows ? state.count : size;
    return {
        visible: rows.slice(0, count),
        shown: Math.min(count, rows.length),
        total: rows.length,
        hasMore: rows.length > count,
        more: () => setState((current) => ({ ...current, count: current.count + size })),
    };
}

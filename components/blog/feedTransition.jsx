"use client";

import { createContext, useContext, useState, useTransition } from "react";

import { cn } from "@/lib/utils";

const FeedNav = createContext({ pending: false, start: (fn) => fn() });

/** Shared by the filters and the feed column: a filter change runs in one transition, so the old feed stays up (dimmed) until the new one is ready. */
export function FeedTransition({ className, children }) {
    const [pending, start] = useTransition();
    return (
        <FeedNav.Provider value={{ pending, start }}>
            <div className={className}>{children}</div>
        </FeedNav.Provider>
    );
}

export const useFeedNav = () => useContext(FeedNav);

/**
 * The feed column. It dims while a filter change loads and, once the new posts arrive, remounts so they rise in turn
 * (`data-feed-fresh` + `data-feed-item`, see globals.css). The first paint is left to the page's own entrance.
 */
export function FeedColumn({ filterKey, className, children }) {
    const { pending } = useFeedNav();
    const [seen, setSeen] = useState(filterKey);
    const [fresh, setFresh] = useState(false);
    if (filterKey !== seen) {
        setSeen(filterKey);
        setFresh(true);
    }
    return (
        <div key={filterKey} aria-busy={pending} data-feed-fresh={fresh ? "" : undefined} className={cn(className, "transition-opacity duration-200", pending && "opacity-50")}>
            {children}
        </div>
    );
}

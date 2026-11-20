"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useTranslations } from "next-intl";

import { RAIL_LABEL } from "@/components/blog/shared";
import { Progress } from "@/components/shadcn/progress";
import { cn } from "@/lib/utils";

import { LuChevronDown } from "react-icons/lu";

// A heading counts as reached once its top passes this line (below the sticky app header).
const LINE = 120;

/** Percentage read of `[data-post-body]` and the heading currently at the top of the viewport. */
// Only the variant that is on screen listens: the other one is hidden by CSS but still mounted.
function useReadingProgress(headings, variant) {
    const [state, setState] = useState({ percent: 0, active: null });
    useEffect(() => {
        const update = () => {
            const body = document.querySelector("[data-post-body]");
            if (!body) return;
            const rect = body.getBoundingClientRect();
            const span = rect.height - window.innerHeight;
            const percent = span <= 0 ? (rect.top < 0 ? 100 : 0) : Math.min(100, Math.max(0, Math.round((-rect.top / span) * 100)));
            let active = null;
            for (const { id } of headings) {
                const el = document.getElementById(id);
                if (el && el.getBoundingClientRect().top <= LINE) active = id;
            }
            setState((prev) => (prev.percent === percent && prev.active === active ? prev : { percent, active }));
        };
        const detach = () => {
            document.removeEventListener("scroll", update, { capture: true });
            window.removeEventListener("resize", update);
        };
        const sync = (on) => {
            detach();
            if (!on) return;
            update();
            // The app shell scrolls inside a section, not the window; scroll does not bubble, so capture it.
            document.addEventListener("scroll", update, { passive: true, capture: true });
            window.addEventListener("resize", update);
        };
        // No matchMedia (old browsers): listen always.
        const mq = window.matchMedia?.(variant === "rail" ? "(min-width: 1024px)" : "(max-width: 1023.98px)");
        if (!mq) {
            sync(true);
            return detach;
        }
        const onChange = (event) => sync(event.matches);
        sync(mq.matches);
        mq.addEventListener("change", onChange);
        return () => {
            mq.removeEventListener("change", onChange);
            detach();
        };
    }, [headings, variant]);
    return state;
}

/**
 * Contents list with a progress bar. `rail` sits in the desktop rail; only its list scrolls, when long.
 * `collapsible` is the bar below lg: sticky at the top of the page scroller while the body is on screen
 * (its parent wraps only this bar and the body), opening a dropdown of the headings.
 */
export default function ReadingToc({ headings, variant = "rail" }) {
    const t = useTranslations("blog.page");
    const labelId = useId();
    const detailsRef = useRef(null);
    const { percent, active } = useReadingProgress(headings, variant);
    if (!headings || headings.length < 2) return null;

    const list = (
        <ol className="flex list-none flex-col gap-0.5 p-0 text-sm">
            {headings.map((heading) => (
                <li key={heading.id} className={heading.depth === 3 ? "pl-3" : undefined}>
                    <a
                        href={`#${heading.id}`}
                        aria-current={active === heading.id ? "location" : undefined}
                        className={cn(
                            "block rounded-r-md border-l-2 py-2.5 pr-2 pl-3 lg:py-1 underline-offset-4 transition-colors hover:underline motion-reduce:transition-none",
                            active === heading.id ? "border-primary bg-primary-soft font-medium text-primary-ink" : "border-transparent text-muted-foreground hover:text-foreground",
                        )}
                    >
                        {heading.text}
                    </a>
                </li>
            ))}
        </ol>
    );

    if (variant === "collapsible") {
        const close = (focusSummary) => {
            const details = detailsRef.current;
            if (!details?.open) return;
            details.open = false;
            if (focusSummary) details.querySelector("summary").focus();
        };
        return (
            // Negative margins take the bar to the page's edges. The page scroller starts below the app
            // header, so top-0 is right under it.
            <div
                className="sticky top-0 z-20 -mx-4 border-b bg-background/95 backdrop-blur sm:-mx-6 lg:hidden"
                onKeyDown={(event) => { if (event.key === "Escape") close(true); }}
            >
                <details ref={detailsRef} className="group">
                    <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 px-4 sm:px-6 [&::-webkit-details-marker]:hidden">
                        <span className={RAIL_LABEL}>{t("toc")}</span>
                        <span className="flex items-center gap-1.5 text-xs text-muted-foreground tabular-nums">
                            {percent}%
                            <LuChevronDown aria-hidden="true" className="size-4 transition-transform group-open:rotate-180 motion-reduce:transition-none" />
                        </span>
                    </summary>
                    {/* A heading link closes the dropdown, so the reader lands on the heading, not on the open list. */}
                    <div
                        className="absolute inset-x-0 top-full max-h-[60dvh] overflow-y-auto overscroll-contain border-b bg-background px-4 py-2 sm:px-6"
                        onClick={(event) => { if (event.target.closest("a")) close(false); }}
                    >
                        {list}
                    </div>
                </details>
                <Progress value={percent} aria-label={t("progress")} className="absolute inset-x-0 -bottom-px h-0.5 rounded-none bg-transparent motion-reduce:*:transition-none" />
            </div>
        );
    }

    return (
        <nav aria-labelledby={labelId} className="flex flex-col gap-2">
            <div className="flex items-baseline justify-between">
                <h2 id={labelId} className={RAIL_LABEL}>{t("toc")}</h2>
                <span className="text-xs text-muted-foreground tabular-nums">{percent}%</span>
            </div>
            <Progress value={percent} aria-label={t("progress")} className="h-1 motion-reduce:*:transition-none" />
            {/* Only the list scrolls, and only when it is longer than what the rail leaves of the screen. */}
            <div className="max-h-[max(8rem,calc(100dvh-30rem))] overflow-y-auto overscroll-contain [scrollbar-width:thin]">
                {list}
            </div>
        </nav>
    );
}

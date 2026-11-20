"use client";

import { useEffect, useId, useState } from "react";
import { useTranslations } from "next-intl";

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

/** Contents list with a progress bar. `rail` is the sticky column's list; `collapsible` is a <details> below lg. */
export default function ReadingToc({ headings, variant = "rail" }) {
    const t = useTranslations("blog.page");
    const labelId = useId();
    const { percent, active } = useReadingProgress(headings, variant);
    if (!headings || headings.length < 2) return null;

    const bar = <Progress value={percent} aria-label={t("progress")} className="h-1.5 motion-reduce:*:transition-none" />;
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
        return (
            <details className="group rounded-xl border bg-card px-4">
                <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-sm font-semibold text-foreground">
                    {t("toc")}
                    <span className="flex items-center gap-2 font-normal text-muted-foreground tabular-nums">
                        {percent}%
                        <LuChevronDown aria-hidden="true" className="size-4 transition-transform group-open:rotate-180" />
                    </span>
                </summary>
                <div className="flex flex-col gap-3 pt-1 pb-3">
                    {bar}
                    {list}
                </div>
            </details>
        );
    }

    return (
        <nav aria-labelledby={labelId} className="flex flex-col gap-3">
            <div className="flex items-baseline justify-between text-sm">
                <h2 id={labelId} className="font-semibold text-foreground">{t("toc")}</h2>
                <span className="text-muted-foreground tabular-nums">{percent}%</span>
            </div>
            {bar}
            {list}
        </nav>
    );
}

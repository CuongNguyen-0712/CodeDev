"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";

import { RAIL_LABEL } from "@/components/blog/shared";
import { Progress } from "@/components/shadcn/progress";
import { cn } from "@/lib/utils";

import { LuChevronDown } from "react-icons/lu";

// A heading counts as reached once its top passes this share of the scroller's visible height.
const READING_LINE = 0.3;
// Room left between a jumped-to heading and the sticky contents bar (or the scroller's top).
const GAP = 16;
// Keyframes in app/globals.css; the class is written out here so Tailwind generates it.
const FLASH = "animate-[toc-flash_600ms_ease-out]";

const isRoot = (el) => el === document.scrollingElement || el === document.documentElement;

/** The element that scrolls the post: the app shell's section, or the document as a fallback. */
function findScroller(el) {
    for (let node = el?.parentElement; node; node = node.parentElement) {
        if (/auto|scroll/.test(getComputedStyle(node).overflowY)) return node;
    }
    return document.scrollingElement ?? document.documentElement;
}

/** Top edge (viewport coordinates) and visible height of the scroller. */
const viewport = (scroller) => (isRoot(scroller)
    ? { top: 0, height: window.innerHeight }
    : { top: scroller.getBoundingClientRect().top, height: scroller.clientHeight });

const smooth = () => (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth");

/**
 * Percentage read of `[data-post-body]` and the heading at the reading line, both measured in the
 * scroller that holds the body. `jump` scrolls that scroller to a heading and holds the clicked item
 * active until the scroll settles.
 */
// Only the variant that is on screen listens: the other one is hidden by CSS but still mounted.
function useReadingProgress(headings, variant) {
    const [state, setState] = useState({ percent: 0, active: null });
    const locked = useRef(false);

    useEffect(() => {
        const update = () => {
            const body = document.querySelector("[data-post-body]");
            if (!body) return;
            const scroller = findScroller(body);
            const view = viewport(scroller);
            const rect = body.getBoundingClientRect();
            const top = rect.top - view.top;
            const span = rect.height - view.height;
            const maxed = scroller.scrollHeight > scroller.clientHeight && scroller.scrollTop >= scroller.scrollHeight - scroller.clientHeight - 1;
            const percent = maxed || top + rect.height <= view.height + 1 ? 100
                : span <= 0 ? 0 : Math.min(100, Math.max(0, Math.round((-top / span) * 100)));
            let active = null;
            // Short final sections never reach the reading line once the scroller stops: then the last heading is current.
            // Not merely when the body's end is in view: on a wide screen that would skip the sections still above it.
            if (maxed) active = headings.at(-1)?.id ?? null;
            else {
                const line = view.top + view.height * READING_LINE;
                for (const { id } of headings) {
                    const el = document.getElementById(id);
                    if (el && el.getBoundingClientRect().top <= line) active = id;
                }
            }
            setState((prev) => {
                const next = locked.current ? prev.active : active;
                return prev.percent === percent && prev.active === next ? prev : { percent, active: next };
            });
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

    /** Scrolls the post's own scroller, never the document, so the shell and its footer stay put. */
    const jump = (id) => {
        const target = document.getElementById(id);
        if (!target) return;
        const scroller = findScroller(document.querySelector("[data-post-body]") ?? target);
        locked.current = true;
        setState((prev) => (prev.active === id ? prev : { ...prev, active: id }));
        history.replaceState(null, "", `#${id}`);
        if (!target.hasAttribute("tabindex")) target.setAttribute("tabindex", "-1");
        target.focus({ preventScroll: true });

        // The sticky contents bar (below lg) covers the top of the scroller; it measures 0 when hidden.
        const bar = document.querySelector("[data-toc-bar]")?.getBoundingClientRect().height ?? 0;
        const top = scroller.scrollTop + target.getBoundingClientRect().top - viewport(scroller).top - bar - GAP;
        scroller.scrollTo({ top: Math.max(0, top), behavior: smooth() });

        // Hold the clicked item until the scroll settles (scrollend, or no scroll for 150ms). It stays current
        // after that until the reader scrolls, even when a short section puts the next heading over the line.
        let timer;
        const release = () => {
            clearTimeout(timer);
            scroller.removeEventListener("scroll", onScroll);
            scroller.removeEventListener("scrollend", release);
            locked.current = false;
            target.classList.remove(FLASH);
            void target.offsetWidth; // restart the flash on a repeated click
            target.classList.add(FLASH);
            target.addEventListener("animationend", () => target.classList.remove(FLASH), { once: true });
        };
        const onScroll = () => {
            clearTimeout(timer);
            timer = setTimeout(release, 150);
        };
        scroller.addEventListener("scroll", onScroll, { passive: true });
        scroller.addEventListener("scrollend", release);
        timer = setTimeout(release, 150);
    };

    return { ...state, jump };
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
    const listRef = useRef(null);
    const markerRef = useRef(null);
    const { percent, active, jump } = useReadingProgress(headings, variant);
    const rail = variant !== "collapsible";

    // Rail: one marker slides to the current item, and the list's own scroll (never its ancestors') keeps it in view.
    useLayoutEffect(() => {
        const marker = markerRef.current;
        const list = listRef.current;
        if (!marker || !list) return;
        const link = list.querySelector("a[aria-current]");
        marker.style.opacity = link ? "1" : "0";
        if (!link) return;
        marker.style.transform = `translate(${link.offsetLeft}px, ${link.offsetTop}px)`;
        marker.style.width = `${link.offsetWidth}px`;
        marker.style.height = `${link.offsetHeight}px`;
        if (link.offsetTop < list.scrollTop || link.offsetTop + link.offsetHeight > list.scrollTop + list.clientHeight) {
            list.scrollTo({ top: link.offsetTop - (list.clientHeight - link.offsetHeight) / 2, behavior: smooth() });
        }
    }, [active]);

    if (!headings || headings.length < 2) return null;

    const onLink = (event, id) => {
        event.preventDefault();
        const details = detailsRef.current;
        if (!details?.open) return jump(id);
        // Close first, then scroll once the dropdown is gone, so its height cannot shift the target.
        details.open = false;
        requestAnimationFrame(() => jump(id));
    };

    const list = (
        <ol className="flex list-none flex-col gap-0.5 p-0 text-sm">
            {headings.map((heading) => (
                <li key={heading.id} className={heading.depth === 3 ? "pl-3" : undefined}>
                    <a
                        href={`#${heading.id}`}
                        onClick={(event) => onLink(event, heading.id)}
                        aria-current={active === heading.id ? "location" : undefined}
                        className={cn(
                            "relative block rounded-r-md border-l-2 border-transparent py-2.5 pr-2 pl-3 lg:py-1 underline-offset-4 transition-colors duration-300 hover:underline motion-reduce:transition-none",
                            active !== heading.id && "text-muted-foreground hover:text-foreground",
                            active === heading.id && "font-medium text-primary-ink",
                            active === heading.id && !rail && "border-primary bg-primary-soft",
                        )}
                    >
                        {heading.text}
                    </a>
                </li>
            ))}
        </ol>
    );

    if (!rail) {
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
                data-toc-bar=""
                className="sticky top-0 z-20 -mx-4 border-b bg-background/95 backdrop-blur sm:-mx-6 lg:hidden"
                onKeyDown={(event) => { if (event.key === "Escape") close(true); }}
            >
                <details ref={detailsRef} className="group [&::details-content]:opacity-0 [&::details-content]:transition-[opacity,content-visibility] [&::details-content]:transition-discrete [&::details-content]:duration-200 open:[&::details-content]:opacity-100 motion-reduce:[&::details-content]:transition-none">
                    <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 px-4 sm:px-6 [&::-webkit-details-marker]:hidden">
                        <span className={RAIL_LABEL}>{t("toc")}</span>
                        <span className="flex items-center gap-1.5 text-xs text-muted-foreground tabular-nums">
                            {percent}%
                            <LuChevronDown aria-hidden="true" className="size-4 transition-transform group-open:rotate-180 motion-reduce:transition-none" />
                        </span>
                    </summary>
                    {/* A heading link closes the dropdown, so the reader lands on the heading, not on the open list. */}
                    <div className="absolute inset-x-0 top-full max-h-[60dvh] overflow-y-auto overscroll-contain border-b bg-background px-4 py-2 animate-in fade-in-0 slide-in-from-top-1 duration-200 sm:px-6">
                        {list}
                    </div>
                </details>
                <Progress value={percent} aria-label={t("progress")} className="absolute inset-x-0 -bottom-px h-0.5 rounded-none bg-transparent *:duration-200 motion-reduce:*:transition-none" />
            </div>
        );
    }

    return (
        <nav aria-labelledby={labelId} className="flex flex-col gap-2">
            <div className="flex items-baseline justify-between">
                <h2 id={labelId} className={RAIL_LABEL}>{t("toc")}</h2>
                <span className="text-xs text-muted-foreground tabular-nums">{percent}%</span>
            </div>
            <Progress value={percent} aria-label={t("progress")} className="h-1 *:duration-200 motion-reduce:*:transition-none" />
            {/* Only the list scrolls, and only when it is longer than what the rail leaves of the screen. */}
            <div ref={listRef} className="relative max-h-[max(8rem,calc(100dvh-30rem))] overflow-y-auto overscroll-contain [scrollbar-width:thin]">
                <span
                    ref={markerRef}
                    aria-hidden="true"
                    className="pointer-events-none absolute top-0 left-0 rounded-r-md border-l-2 border-primary bg-primary-soft opacity-0 transition-[transform,width,height,opacity] duration-300 ease-out motion-reduce:transition-none"
                />
                {list}
            </div>
        </nav>
    );
}

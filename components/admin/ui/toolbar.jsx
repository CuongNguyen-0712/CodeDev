'use client';

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { cn } from "@/lib/utils";
import { Button } from "@/components/shadcn/button";

import { LuChevronDown, LuListFilter } from "react-icons/lu";

// The container's `@xl` (36rem). Narrower than this the filters move into a bottom sheet.
const NARROW = 576;
const CLOSE_DRAG = 80;

/**
 * One row above a list: search and filters on the left, a count, and `actions` pushed right.
 * When the toolbar is narrower than `@xl` the filters leave the row: a "Filters" button (with `active`,
 * the number switched on) slides them up as a sheet from the bottom, like a phone's own sheets: a
 * grabber, a dimmed list behind, tap outside or drag down to close. They are rendered once, in the row
 * or in the sheet, never both. (The sheet is portaled: the admin view is a size container, which would
 * otherwise anchor `fixed` to the view instead of the screen.)
 */
export default function Toolbar({ search, filters, count, actions, active = 0 }) {
    const root = useRef(null);
    const [narrow, setNarrow] = useState(false);
    const [open, setOpen] = useState(false);
    const [drag, setDrag] = useState(0);
    const start = useRef(null);

    // A width of 0 is "not measured" (server render, jsdom): keep the filters in the row.
    useLayoutEffect(() => {
        const node = root.current;
        if (!node) return undefined;
        const measure = () => setNarrow(node.clientWidth > 0 && node.clientWidth < NARROW);
        measure();
        if (typeof ResizeObserver === "undefined") return undefined;
        const observer = new ResizeObserver(measure);
        observer.observe(node);
        return () => observer.disconnect();
    }, []);

    const sheet = open && narrow;
    useEffect(() => {
        if (!sheet) return undefined;
        const onKey = (event) => event.key === "Escape" && setOpen(false);
        document.addEventListener("keydown", onKey);
        return () => document.removeEventListener("keydown", onKey);
    }, [sheet]);

    const pointerDown = (event) => { start.current = event.clientY; event.currentTarget.setPointerCapture?.(event.pointerId); };
    const pointerMove = (event) => { if (start.current != null) setDrag(Math.max(0, event.clientY - start.current)); };
    const pointerUp = () => {
        if (start.current == null) return;
        start.current = null;
        if (drag > CLOSE_DRAG) setOpen(false);
        setDrag(0);
    };

    return (
        <div ref={root} className="mb-3 flex flex-wrap items-center gap-2">
            {search && <div className="min-w-0 flex-1 @xl:flex-none">{search}</div>}
            {filters && narrow && (
                <Button type="button" variant="outline" aria-haspopup="dialog" aria-expanded={sheet} onClick={() => setOpen(true)} className="shrink-0">
                    <LuListFilter aria-hidden="true" />
                    Filters
                    {active > 0 && <span className="grid size-5 place-items-center rounded-full bg-primary text-xs font-semibold text-primary-foreground" aria-label={`${active} active`}>{active}</span>}
                    <LuChevronDown aria-hidden="true" />
                </Button>
            )}
            {filters && !narrow && filters}
            {count && <div className="@max-xl:order-last @max-xl:w-full">{count}</div>}
            {actions && <div className="ml-auto flex items-center gap-2">{actions}</div>}
            {sheet && filters && createPortal(
                <>
                    <div aria-hidden="true" className="fixed inset-0 z-50 bg-black/40 animate-in fade-in-0 duration-200" onClick={() => setOpen(false)} />
                    <div
                        role="dialog"
                        aria-modal="true"
                        aria-label="Filters"
                        style={drag ? { transform: `translateY(${drag}px)`, transition: "none" } : undefined}
                        className={cn(
                            "fixed inset-x-0 bottom-0 z-50 flex max-h-[85dvh] flex-col rounded-t-2xl border-t border-border bg-popover text-popover-foreground shadow-2xl",
                            "animate-in slide-in-from-bottom duration-300 ease-out"
                        )}
                    >
                        <div className="touch-none px-4 pt-2 pb-1" onPointerDown={pointerDown} onPointerMove={pointerMove} onPointerUp={pointerUp} onPointerCancel={pointerUp}>
                            <span aria-hidden="true" className="mx-auto block h-1 w-10 rounded-full bg-muted-foreground/30" />
                            <div className="flex items-center justify-between pt-2">
                                <h2 className="text-base font-semibold">Filters</h2>
                                <Button type="button" variant="ghost" size="sm" onClick={() => setOpen(false)}>Done</Button>
                            </div>
                        </div>
                        <div
                            className={cn(
                                "grid gap-3 overflow-y-auto overscroll-contain px-4 pt-2 pb-[calc(1rem+env(safe-area-inset-bottom))]",
                                "[&>*]:min-w-0 [&_[data-slot=select-trigger]]:h-11 [&_[data-slot=select-trigger]]:w-full [&_[role=group]]:grid [&_[role=group]]:grid-cols-2 [&_[role=group]>span]:hidden [&_[role=group]>div]:w-full"
                            )}
                        >
                            {filters}
                        </div>
                    </div>
                </>,
                document.body
            )}
        </div>
    );
}

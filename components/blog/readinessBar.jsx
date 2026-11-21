"use client";

import { useTranslations } from "next-intl";

import { Button } from "@/components/shadcn/button";
import { Spinner } from "@/components/shadcn/spinner";
import { cn } from "@/lib/utils";

import { LuChevronUp, LuHistory } from "react-icons/lu";

/**
 * Below `lg` the readiness panel is a Sheet, so its entry sits where a thumb reaches it: a bar pinned to the bottom of the page
 * with the score as a ring. At 80 or more it takes the card's success tint. `buttonRef` is where focus returns when the Sheet closes.
 * `onHistory` (with `historyRef`, `historyBusy`) adds the revision history as a square button beside it: the two post tools sit together.
 */
export default function ReadinessBar({ score, onOpen, buttonRef, onHistory, historyRef, historyBusy }) {
    const t = useTranslations("blog.editor");
    const ready = score >= 80;
    return (
        <div className="sticky bottom-0 z-10 flex gap-2 border-t bg-background px-4 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] sm:px-5 lg:hidden">
            <Button
                ref={buttonRef}
                type="button"
                variant="outline"
                aria-label={t("check", { n: score })}
                data-ready={ready ? "" : undefined}
                onClick={onOpen}
                className="h-12 min-w-0 flex-1 justify-between gap-3 px-3 transition-colors duration-500 data-ready:border-success/40 data-ready:bg-success-soft"
            >
                <span className="flex min-w-0 items-center gap-3">
                    <svg viewBox="0 0 36 36" aria-hidden="true" className="size-9 shrink-0 -rotate-90">
                        <circle cx="18" cy="18" r="15" pathLength="100" fill="none" strokeWidth="4" className="stroke-muted" />
                        <circle
                            cx="18"
                            cy="18"
                            r="15"
                            pathLength="100"
                            fill="none"
                            strokeWidth="4"
                            strokeLinecap="round"
                            strokeDasharray={`${score} 100`}
                            className={cn("transition-[stroke-dasharray,stroke] duration-700 ease-out", ready ? "stroke-success" : "stroke-primary")}
                        />
                    </svg>
                    <span className="flex min-w-0 flex-col items-start leading-tight">
                        <span className="truncate text-sm font-medium">{t("readinessBar.title")}</span>
                        <span className="text-xs font-normal text-muted-foreground tabular-nums">{t("readinessBar.score", { n: score })}</span>
                    </span>
                </span>
                <LuChevronUp aria-hidden="true" className="text-muted-foreground" />
            </Button>
            {onHistory && (
                <Button ref={historyRef} type="button" variant="outline" size="icon" aria-label={t("history")} disabled={historyBusy} onClick={onHistory} className="size-12 shrink-0">
                    {historyBusy ? <Spinner /> : <LuHistory aria-hidden="true" className="size-5" />}
                </Button>
            )}
        </div>
    );
}

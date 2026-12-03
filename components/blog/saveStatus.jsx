"use client";

import { useLocale, useTranslations } from "next-intl";

import { Button } from "@/components/shadcn/button";
import { Spinner } from "@/components/shadcn/spinner";
import { cn } from "@/lib/utils";

import { LuCircleAlert, LuDot, LuRotateCw, LuTriangleAlert } from "react-icons/lu";

// The autosave state in the top bar, one string per state. Only "saved"/"idle" hide below md; the rest stay visible.
// Only the states that need the author (error, invalid, conflict, blocked) are announced, not every save at each pause.
// `reason`: why the server refused this content ("invalid"); the next edit saves again, so there is no Retry.
export default function SaveStatus({ status, savedAt, onRetry, reason }) {
    const t = useTranslations("blog.editor");
    const locale = useLocale();
    const time = savedAt && new Date(savedAt).toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" });
    const quiet = status === "saved" || status === "idle";
    const text = status === "dirty" ? t("unsaved")
        : status === "saving" ? t("saving")
            : status === "error" ? t("saveError")
                : status === "invalid" ? t("saveInvalid", { reason: reason || t("notSaved") })
                : status === "conflict" ? t("conflict")
                    : status === "blocked" ? t("saveBlocked")
                        : time ? t("savedAt", { time }) : null;

    const loud = ["error", "invalid", "conflict", "blocked"].includes(status);
    const failed = ["error", "invalid", "blocked"].includes(status);
    // Below md the bar has no room for words: each state is one mark (the words stay for screen readers), so it never pushes the bar.
    const Mark = status === "saving" ? Spinner : failed ? LuCircleAlert : status === "conflict" ? LuTriangleAlert : status === "dirty" ? LuDot : null;

    return (
        <>
            <span className="sr-only" aria-live="polite">{loud ? text : ""}</span>
            <span
                title={text || undefined}
                className={cn(
                    "inline-flex min-w-0 shrink items-center gap-1 text-xs text-muted-foreground tabular-nums",
                    quiet && "sr-only md:not-sr-only",
                    failed && "text-destructive",
                    status === "conflict" && "text-warning",
                )}
            >
                {Mark && <Mark aria-hidden="true" className={cn("size-3.5 shrink-0", status === "dirty" && "size-5 text-warning", status !== "saving" && "md:hidden")} />}
                <span className="truncate max-md:sr-only">{text}</span>
                {status === "error" && (
                    <Button type="button" variant="link" size="sm" className="h-auto shrink-0 px-1 text-xs max-md:size-8 max-md:p-0" aria-label={t("retry")} onClick={onRetry}>
                        <LuRotateCw aria-hidden="true" className="md:hidden" />
                        <span className="max-md:hidden">{t("retry")}</span>
                    </Button>
                )}
            </span>
        </>
    );
}

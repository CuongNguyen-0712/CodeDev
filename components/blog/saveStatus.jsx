"use client";

import { useLocale, useTranslations } from "next-intl";

import { Button } from "@/components/shadcn/button";
import { Spinner } from "@/components/shadcn/spinner";
import { cn } from "@/lib/utils";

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

    return (
        <>
            <span className="sr-only" aria-live="polite">{loud ? text : ""}</span>
            <span
                className={cn(
                    "inline-flex shrink-0 items-center gap-1 text-xs text-muted-foreground tabular-nums",
                    quiet && "sr-only md:not-sr-only",
                    ["error", "invalid", "blocked"].includes(status) && "text-destructive",
                    status === "conflict" && "text-warning",
                )}
            >
                {status === "saving" && <Spinner className="size-3" aria-hidden="true" />}
                {text}
                {status === "error" && (
                    <Button type="button" variant="link" size="sm" className="h-auto px-1 text-xs" onClick={onRetry}>{t("retry")}</Button>
                )}
            </span>
        </>
    );
}

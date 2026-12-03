"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";

import { Link, useRouter } from "@/i18n/navigation";
import { Badge } from "@/components/shadcn/badge";
import { Button } from "@/components/shadcn/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/shadcn/dropdown-menu";
import { Separator } from "@/components/shadcn/separator";
import { Spinner } from "@/components/shadcn/spinner";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/shadcn/tooltip";
import { cn } from "@/lib/utils";
import ConfirmDialog from "@/components/blog/confirmDialog";
import SaveStatus from "@/components/blog/saveStatus";
import { formatScheduleTime } from "@/components/blog/shared";

import { LuChevronDown, LuEllipsis, LuX } from "react-icons/lu";

// Same mapping as the list on /blog/me.
const STATUS = { draft: "muted", pending: "info", published: "success", rejected: "warning", hidden: "destructive", scheduled: "primary", archived: "muted" };

// The page's own bar (the app header is not shown here): close, title, status, then Save draft and the primary action.
// `dirty`: the server is behind, so closing asks first. `save`: the autosave { status, savedAt, onRetry }.
// `unpublished`: a post published before whose draft has moved past the committed copy. `onSaveDraft` / `onPrimary` are left out when the post is locked.
// `onSchedule` turns the primary into a split button: `nowLabel` / "Schedule…", or, with `scheduledAt`, "Change time" / "Cancel schedule".
export default function EditorTopBar({
    title, status, save, unpublished, primaryLabel, onPrimary, onSaveDraft, busy, pending, dirty,
    nowLabel, onSchedule, scheduledAt, onCancelSchedule,
}) {
    const t = useTranslations("blog.editor");
    const locale = useLocale();
    const [cancelling, setCancelling] = useState(false);
    const scheduled = status === "scheduled" && !!scheduledAt;
    const tStatus = useTranslations("blog.mine.status");
    const router = useRouter();
    const [leaving, setLeaving] = useState(false);

    return (
        <header className="sticky top-0 z-20 flex h-12 shrink-0 items-center gap-1 border-b bg-background px-2 sm:gap-2 sm:px-3">
            <Tooltip>
                <TooltipTrigger asChild>
                    {dirty ? (
                        <Button type="button" variant="ghost" size="icon-sm" className="max-sm:size-10" aria-label={t("close")} onClick={() => setLeaving(true)}>
                            <LuX aria-hidden="true" />
                        </Button>
                    ) : (
                        <Button asChild variant="ghost" size="icon-sm" className="max-sm:size-10">
                            <Link href="/blog/me" aria-label={t("close")}><LuX aria-hidden="true" /></Link>
                        </Button>
                    )}
                </TooltipTrigger>
                <TooltipContent side="bottom">{t("close")}</TooltipContent>
            </Tooltip>
            <Separator orientation="vertical" className="mx-1 data-[orientation=vertical]:h-4 max-sm:hidden" />
            <p className="min-w-0 flex-1 truncate text-sm font-semibold">{title || t("newPost")}</p>
            {scheduled ? (
                <Badge variant="primary" className="shrink-0 tabular-nums">
                    <time dateTime={new Date(scheduledAt).toISOString()}>{t("scheduledBadge", { time: formatScheduleTime(scheduledAt, locale) })}</time>
                </Badge>
            ) : (
                // "Draft" is the default state, so on a phone it gives its room to the title; any other status stays.
                <Badge variant={STATUS[status] || "muted"} className={cn("shrink-0 tabular-nums", status === "draft" && "max-sm:hidden")}>
                    {STATUS[status] ? tStatus(status) : status}
                    {/* An untrusted author's schedule waits for review with its time. */}
                    {status === "pending" && scheduledAt && <> · <time dateTime={new Date(scheduledAt).toISOString()}>{formatScheduleTime(scheduledAt, locale)}</time></>}
                </Badge>
            )}
            {unpublished && <Badge variant="info" className="shrink-0 max-sm:hidden">{t("unpublished")}</Badge>}
            <SaveStatus {...save} />
            {onSaveDraft && (
                <>
                    <Tooltip>
                        <TooltipTrigger asChild>
                            <Button type="button" variant="outline" size="sm" className="max-sm:hidden" disabled={busy} onClick={onSaveDraft}>
                                {t("saveDraft")}
                            </Button>
                        </TooltipTrigger>
                        <TooltipContent side="bottom">{t("saveDraftHint")}</TooltipContent>
                    </Tooltip>
                    <DropdownMenu>
                        <Tooltip>
                            <TooltipTrigger asChild>
                                <DropdownMenuTrigger asChild>
                                    <Button type="button" variant="ghost" size="icon-sm" className="size-10 sm:hidden" aria-label={t("moreActions")}>
                                        <LuEllipsis aria-hidden="true" />
                                    </Button>
                                </DropdownMenuTrigger>
                            </TooltipTrigger>
                            <TooltipContent side="bottom">{t("moreActions")}</TooltipContent>
                        </Tooltip>
                        <DropdownMenuContent align="end" onCloseAutoFocus={(event) => event.preventDefault()}>
                            <DropdownMenuItem disabled={busy} onSelect={onSaveDraft}>{t("saveDraft")}</DropdownMenuItem>
                        </DropdownMenuContent>
                    </DropdownMenu>
                </>
            )}
            {onPrimary && (
                <div className="flex shrink-0 items-center">
                    <Button type="button" size="sm" className={cn("max-sm:h-10", onSchedule && "rounded-r-none")} disabled={busy} onClick={onPrimary}>
                        {pending && <Spinner />}
                        {primaryLabel}
                    </Button>
                    {onSchedule && (
                        <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                                <Button type="button" size="icon-sm" className="rounded-l-none border-l border-primary-foreground/30 max-sm:h-10" disabled={busy} aria-label={t("publishOptions")}>
                                    <LuChevronDown aria-hidden="true" />
                                </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end" onCloseAutoFocus={(event) => event.preventDefault()}>
                                {scheduled ? (
                                    <>
                                        <DropdownMenuItem onSelect={onSchedule}>{t("reschedule")}</DropdownMenuItem>
                                        <DropdownMenuItem onSelect={() => setCancelling(true)}>{t("cancelSchedule")}</DropdownMenuItem>
                                    </>
                                ) : (
                                    <>
                                        <DropdownMenuItem onSelect={onPrimary}>{nowLabel}</DropdownMenuItem>
                                        <DropdownMenuItem onSelect={onSchedule}>{t("scheduleMenu")}</DropdownMenuItem>
                                    </>
                                )}
                            </DropdownMenuContent>
                        </DropdownMenu>
                    )}
                </div>
            )}
            <ConfirmDialog
                open={cancelling}
                onOpenChange={setCancelling}
                title={t("cancelScheduleTitle")}
                description={t("cancelScheduleBody")}
                confirmLabel={t("cancelSchedule")}
                onConfirm={onCancelSchedule}
                variant="default"
            />
            <ConfirmDialog
                open={leaving}
                onOpenChange={setLeaving}
                title={t("leaveTitle")}
                description={t("leaveBody")}
                confirmLabel={t("leave")}
                onConfirm={() => router.push("/blog/me")}
            />
        </header>
    );
}

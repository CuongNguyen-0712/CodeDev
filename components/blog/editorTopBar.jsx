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
import ConfirmDialog from "@/components/blog/confirmDialog";

import { LuEllipsis, LuX } from "react-icons/lu";

// Same mapping as the list on /blog/me.
const STATUS = { draft: "muted", pending: "info", published: "success", rejected: "warning", hidden: "destructive" };

// The page's own bar (the app header is not shown here): close, title, status, then Save draft and the primary action.
// `dirty`: closing asks first. `onSaveDraft` / `onPrimary` are left out when the post is locked or has nothing to save.
export default function EditorTopBar({ title, status, savedAt, primaryLabel, onPrimary, onSaveDraft, busy, pending, dirty }) {
    const t = useTranslations("blog.editor");
    const tStatus = useTranslations("blog.mine.status");
    const locale = useLocale();
    const router = useRouter();
    const [leaving, setLeaving] = useState(false);
    const time = savedAt && savedAt.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" });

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
            <Badge variant={STATUS[status] || "muted"} className="shrink-0">{STATUS[status] ? tStatus(status) : status}</Badge>
            {/* Read out at every width, shown from md where the bar has room. */}
            <span className="sr-only shrink-0 text-xs text-muted-foreground tabular-nums md:not-sr-only" aria-live="polite">
                {dirty ? t("unsaved") : time ? t("savedAt", { time }) : null}
            </span>
            {onSaveDraft && (
                <>
                    <Button type="button" variant="outline" size="sm" className="max-sm:hidden" disabled={busy} onClick={onSaveDraft}>
                        {t("saveDraft")}
                    </Button>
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
                <Button type="button" size="sm" className="max-sm:h-10" disabled={busy} onClick={onPrimary}>
                    {pending && <Spinner />}
                    {primaryLabel}
                </Button>
            )}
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

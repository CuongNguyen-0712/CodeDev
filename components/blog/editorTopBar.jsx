"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";

import { Link, useRouter } from "@/i18n/navigation";
import { Badge } from "@/components/shadcn/badge";
import { Button } from "@/components/shadcn/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/shadcn/dropdown-menu";
import { Separator } from "@/components/shadcn/separator";
import { Spinner } from "@/components/shadcn/spinner";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/shadcn/tooltip";
import ConfirmDialog from "@/components/blog/confirmDialog";
import SaveStatus from "@/components/blog/saveStatus";

import { LuEllipsis, LuX } from "react-icons/lu";

// Same mapping as the list on /blog/me.
const STATUS = { draft: "muted", pending: "info", published: "success", rejected: "warning", hidden: "destructive" };

// The page's own bar (the app header is not shown here): close, title, status, then Save draft and the primary action.
// `dirty`: the server is behind, so closing asks first. `save`: the autosave { status, savedAt, onRetry }.
// `unpublished`: a committed post whose draft has moved on. `onSaveDraft` / `onPrimary` are left out when the post is locked.
export default function EditorTopBar({ title, status, save, unpublished, primaryLabel, onPrimary, onSaveDraft, busy, pending, dirty }) {
    const t = useTranslations("blog.editor");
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
            <Badge variant={STATUS[status] || "muted"} className="shrink-0">{STATUS[status] ? tStatus(status) : status}</Badge>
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

"use client";

import { useTranslations } from "next-intl";

import { Button } from "@/components/shadcn/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/shadcn/select";
import { Separator } from "@/components/shadcn/separator";
import { Spinner } from "@/components/shadcn/spinner";
import { Tabs, TabsList, TabsTrigger } from "@/components/shadcn/tabs";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/shadcn/tooltip";
import { EDITOR_FRAME } from "@/components/blog/shared";
import { cn } from "@/lib/utils";

import { LuBold, LuCode, LuHistory, LuImagePlus, LuItalic, LuLink, LuList, LuListOrdered, LuPanelRight, LuQuote, LuRedo2, LuSquareCode, LuUndo2 } from "react-icons/lu";

// action -> icon and the key of its name under blog.editor.
const BUTTONS = [
    { action: "bold", icon: LuBold, key: "md.bold" },
    { action: "italic", icon: LuItalic, key: "italic" },
    { action: "code", icon: LuCode, key: "md.code" },
    { action: "link", icon: LuLink, key: "md.link" },
    { action: "list", icon: LuList, key: "md.list" },
    { action: "olist", icon: LuListOrdered, key: "olist" },
    { action: "quote", icon: LuQuote, key: "quote" },
    { action: "codeblock", icon: LuSquareCode, key: "md.codeblock" },
];
const BLOCKS = [["paragraph", "paragraph"], ["h2", "heading2"], ["h3", "heading3"], ["h4", "heading4"]];

// An icon button named by its aria-label, with the same words in a Tooltip, as the workspace bars do.
function IconButton({ label, children, ...props }) {
    return (
        <Tooltip>
            <TooltipTrigger asChild>
                <Button type="button" variant="ghost" size="icon-sm" aria-label={label} {...props} className={cn("max-sm:size-9", props.className)}>{children}</Button>
            </TooltipTrigger>
            <TooltipContent side="bottom">{label}</TooltipContent>
        </Tooltip>
    );
}

// Write / Preview. Below `md` the page puts a full-width copy above the sheet and this one hides, so the bar keeps only formatting.
export function ModeTabs({ tab, onTabChange, className, full = false }) {
    const t = useTranslations("blog.editor");
    return (
        <Tabs value={tab} onValueChange={onTabChange} className={className}>
            <TabsList className={cn(full && "h-10 w-full")}>
                <TabsTrigger value="write" className={cn(full && "flex-1")}>{t("write")}</TabsTrigger>
                <TabsTrigger value="preview" className={cn(full && "flex-1")}>{t("preview")}</TabsTrigger>
            </TabsList>
        </Tabs>
    );
}

// The second bar, sticky under the top bar. `disabled`: nothing to format (locked post).
// `onTogglePanel` belongs to the side panel (from `lg`; below it the readiness bar opens the Sheet): its button shows only when the page passes it.
// `onHistory` (with `historyRef`, where focus returns): opens the revision history from `lg`, beside the panel toggle; below it the readiness bar carries that button. Shown only when the page passes it.
// `onUndo` / `onRedo` with `canUndo` / `canRedo`: the editor's own history (the shortcuts live in the fields).
export default function EditorToolbar({ onAction, onImage, onUndo, onRedo, canUndo, canRedo, tab, onTabChange, panelOpen, onTogglePanel, disabled, uploading, onHistory, historyRef, historyBusy }) {
    const t = useTranslations("blog.editor");
    const writing = tab === "write";
    return (
        <div role="toolbar" aria-label={t("formatting")} className="sticky top-12 z-10 flex h-11 shrink-0 overflow-x-auto overflow-y-hidden overscroll-x-contain border-b bg-background [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {/* The page's content container, so these controls line up with the doc column. */}
            {/* Below md the row is as wide as its controls (w-max), so the gutter shows at both ends while it scrolls. */}
            <div className={cn(EDITOR_FRAME, "flex items-center gap-0.5 sm:gap-1 max-md:w-max max-md:min-w-full max-md:max-w-none max-md:shrink-0")}>
            <IconButton label={t("undo")} className="shrink-0" disabled={disabled || !writing || !canUndo} onClick={onUndo}>
                <LuUndo2 aria-hidden="true" />
            </IconButton>
            <IconButton label={t("redo")} className="shrink-0" disabled={disabled || !writing || !canRedo} onClick={onRedo}>
                <LuRedo2 aria-hidden="true" />
            </IconButton>
            <Separator orientation="vertical" className="mx-0.5 shrink-0 data-[orientation=vertical]:h-4 sm:mx-1" />
            {/* A controlled empty value: the select acts as a menu, so choosing the same block twice still fires. */}
            <Select value="" onValueChange={onAction} disabled={disabled || !writing}>
                <SelectTrigger size="sm" className="shrink-0 max-sm:data-[size=sm]:h-9" aria-label={t("blockType")}>
                    <SelectValue placeholder={t("paragraph")} />
                </SelectTrigger>
                <SelectContent onCloseAutoFocus={(event) => event.preventDefault()}>
                    {BLOCKS.map(([action, key]) => <SelectItem key={action} value={action}>{t(key)}</SelectItem>)}
                </SelectContent>
            </Select>
            <Separator orientation="vertical" className="mx-0.5 shrink-0 data-[orientation=vertical]:h-4 sm:mx-1" />
            {BUTTONS.map(({ action, icon: Icon, key }) => (
                <IconButton key={action} label={t(key)} className="shrink-0" disabled={disabled || !writing} onClick={() => onAction(action)}>
                    <Icon aria-hidden="true" />
                </IconButton>
            ))}
            {writing && (
                <IconButton label={t("addImage")} className="shrink-0" disabled={disabled} onClick={onImage}>
                    {uploading ? <Spinner /> : <LuImagePlus aria-hidden="true" />}
                </IconButton>
            )}
            <div className="ml-auto flex shrink-0 items-center gap-2 pl-2 max-md:hidden">
                <ModeTabs tab={tab} onTabChange={onTabChange} className="max-md:hidden" />
                {onHistory && (
                    <IconButton ref={historyRef} label={t("history")} className="max-lg:hidden" disabled={historyBusy} onClick={onHistory}>
                        {historyBusy ? <Spinner /> : <LuHistory aria-hidden="true" />}
                    </IconButton>
                )}
                {onTogglePanel && (
                    <IconButton label={t("togglePanel")} className="max-lg:hidden" aria-pressed={!!panelOpen} onClick={onTogglePanel}>
                        <LuPanelRight aria-hidden="true" />
                    </IconButton>
                )}
            </div>
            </div>
        </div>
    );
}

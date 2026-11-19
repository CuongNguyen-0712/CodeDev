'use client'

import { useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";

import { formatFileSize } from "@/lib/chat/fileInfo";
import { EDIT_WINDOW_MS } from "@/lib/chat/limits";
import { formatRelative } from "@/lib/format";
import { cn } from "@/lib/utils";

import FileIcon from "@/components/chat/fileIcon";
import MessageBody from "@/components/chat/messageBody";
import ReactionPicker from "@/components/chat/reactionPicker";
import ReplyQuote from "@/components/chat/replyQuote";
import ReportDialog from "@/components/chat/reportDialog";
import UserAvatar from "@/components/chat/userAvatar";
import { showAlert } from "@/components/ui/alert";
import ImageLightbox from "@/components/ui/imageLightbox";

import {
    AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
    AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/shadcn/alert-dialog";
import { Button } from "@/components/shadcn/button";
import {
    DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/shadcn/dropdown-menu";
import { Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from "@/components/shadcn/popover";

import { LuCheck, LuCheckCheck, LuCopy, LuDownload, LuEllipsis, LuFlag, LuPencil, LuReply, LuSmilePlus, LuUndo2 } from "react-icons/lu";

/** True when every other member has read up to `seq` (seqs are bigint strings, so never compared as text). */
export function seenByAll(seq, others) {
    try {
        return others.length > 0 && others.every((m) => BigInt(m.lastReadSeq ?? 0) >= BigInt(seq));
    } catch {
        return false;
    }
}

// Quick actions show on hover or focus on desktop; touch uses the ⋯ menu.
const QUICK = "shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover/msg:opacity-100 group-focus-within/msg:opacity-100 focus-visible:opacity-100 max-md:hidden";
const CHIP = "inline-flex h-6 items-center gap-1 rounded-full border px-2 text-xs font-medium tabular-nums transition-colors";

const MAX_IMAGE_H = 288;   // px, the max-h-72 cap: width must follow it, or a tall image is squeezed instead of scaled
const nameOf = (user, someone) => user?.nickname || user?.username || someone;

function Status({ message, others, failure, onRetry, onDiscard }) {
    const t = useTranslations("chat.bubble");
    if (message.status === "sending") return <span>{t("sending")}</span>;
    if (message.status === "failed") {
        return (
            <span className="flex flex-wrap items-center justify-end gap-x-1 text-destructive">
                {failure?.message || t("notSent")}
                {failure?.retryable !== false && <Button type="button" variant="link" size="xs" onClick={() => onRetry(message)}>{t("retry")}</Button>}
                <Button type="button" variant="link" size="xs" onClick={() => onDiscard(message)}>{t("discard")}</Button>
            </span>
        );
    }
    const seen = seenByAll(message.seq, others);
    const Icon = seen ? LuCheckCheck : LuCheck;
    return (
        <span className={cn("inline-flex", seen && "text-primary-ink")}>
            <Icon className="size-3.5" aria-hidden="true" />
            <span className="sr-only">{seen ? t("seen") : t("sent")}</span>
        </span>
    );
}

/**
 * One message. Mine sit on the right with their send state (sending / failed / ✓ / ✓✓); `others` are the
 * other members (for ✓✓). `failure`: { message, retryable } for a failed send, when known. Reply shows when
 * `onReply` is given; React and the chips toggle only when `canReact` (an accepted member); `flash` rings
 * the message after a jump to it.
 */
export default function MessageBubble({ message, mine = false, meId, others, showSender = false, groupStart = true, groupEnd = true, failure, canReact = false, flash = false, onRetry, onDiscard, onStartEdit, onUnsend, onReport, onReply, onReact, onJump }) {
    const t = useTranslations("chat.bubble");
    const tc = useTranslations("chat");
    const someone = tc("someone");
    const locale = useLocale();
    const who = (user) => nameOf(user, someone);
    const [openedAt, setOpenedAt] = useState(0);
    const [confirmUnsend, setConfirmUnsend] = useState(false);
    const [reporting, setReporting] = useState(false);
    const [reacting, setReacting] = useState(false);
    const afterMenu = useRef(null);   // "react" | "reply" | "edit": what the chosen item does once the menu has closed, so its focus return does not undo it

    const sent = message.seq != null && !message.deleted;
    const canEdit = mine && sent && openedAt - Date.parse(message.createdAt) < EDIT_WINDOW_MS && Boolean(onStartEdit);
    const hasMenu = sent;
    const unsent = message.seq == null;
    // A message without `kind` on an attachment is an image.
    const images = (message.attachments || []).filter((a) => a.kind !== "file");
    const files = (message.attachments || []).filter((a) => a.kind === "file");
    // An unsent image shows its local blob preview; a sent one opens through the attachment route (also its original).
    const gallery = images.map((a, index) => {
        const alt = images.length > 1 ? t("attachedImageOf", { index: index + 1, total: images.length }) : t("attachedImage");
        return unsent ? { src: a.previewUrl, alt } : { src: `/api/chat/attachments/${a.id}`, alt, original: `/api/chat/attachments/${a.id}` };
    });
    const lift = message.replyTo ? "-mt-3 relative" : "";   // the reply's first piece covers the quote's bottom padding
    const copy = () => navigator.clipboard.writeText(message.body).then(
        () => showAlert(200, t("copied")),
        () => showAlert(500, t("copyFailed")),
    );

    return (
        // A group (messageGroups.js) shows the name once at its top and the avatar and time once at its foot;
        // the avatar sits beside the last bubble, not beside the time under it. Name and time line up with the
        // bubble's text: 32px avatar + 8px gap + the bubble's 12px padding = pl-13.
        <li data-message-id={message.id ?? undefined} data-flash={flash || undefined} tabIndex={-1} className={cn("group/msg flex flex-col outline-none", mine ? "items-end" : "items-start", groupStart ? "mt-4 first:mt-0" : "mt-0.5")}>
            {showSender && !mine && groupStart && <span className="mb-1 pl-13 text-xs text-muted-foreground">{who(message.sender)}</span>}
            <div className={cn("flex w-full items-end gap-2", mine && "flex-row-reverse")}>
                {!mine && (groupEnd
                    ? <UserAvatar name={who(message.sender)} image={message.sender?.image} className="size-8" />
                    : <span aria-hidden="true" className="size-8 shrink-0" />)}
                <div className={cn("flex max-w-[85%] min-w-0 flex-col gap-1 rounded-2xl transition-shadow motion-reduce:transition-none group-data-[flash]/msg:ring-2 group-data-[flash]/msg:ring-ring group-data-[flash]/msg:ring-offset-2 group-data-[flash]/msg:ring-offset-background sm:max-w-[75%]", mine ? "items-end" : "items-start")}>
                    <Popover open={reacting} onOpenChange={setReacting}>
                    <PopoverAnchor asChild>
                    <div className={cn("flex min-w-0 max-w-full items-center gap-1", mine && "flex-row-reverse")}>
                        {message.deleted ? (
                            <p className="rounded-2xl border px-3 py-2 text-sm text-muted-foreground italic">{t("unsentMessage")}</p>
                        ) : (
                            // Images, files and text are separate pieces, like other messengers: only text sits in a coloured bubble.
                            <div className={cn("flex min-w-0 max-w-full flex-col gap-1", mine ? "items-end" : "items-start", message.status === "sending" && "opacity-70")}>
                                <ReplyQuote replyTo={message.replyTo} replierName={who(message.sender)} replierId={message.sender?.id} mine={mine} meId={meId} onJump={onJump} />
                                {images.length > 0 && (
                                    <div className={cn("overflow-hidden rounded-2xl", lift, images.length > 1 && "grid w-64 max-w-full grid-cols-2 gap-0.5")}>
                                        {images.map((a, index) => {
                                            const sized = images.length === 1 && a.width && a.height;
                                            const tile = images.length > 1 && "block aspect-square odd:last:col-span-2 odd:last:aspect-[2/1]";
                                            const img = (
                                                // eslint-disable-next-line @next/next/no-img-element -- the route 302s to a short-lived signed URL; previewUrl is a local blob while sending
                                                <img
                                                    src={gallery[index].src}
                                                    alt={gallery[index].alt}
                                                    width={a.width || undefined}
                                                    height={a.height || undefined}
                                                    loading="lazy"
                                                    style={sized ? { width: Math.min(a.width, MAX_IMAGE_H * a.width / a.height), aspectRatio: `${a.width} / ${a.height}` } : undefined}
                                                    className={images.length > 1 ? "size-full bg-muted object-cover" : sized ? "h-auto max-h-72 max-w-full bg-muted object-cover" : "h-auto max-h-72 w-auto max-w-full bg-muted object-cover"}
                                                />
                                            );
                                            // Unsent images open their blob preview; the original link is only offered once the send claimed the attachment.
                                            return (
                                                <ImageLightbox key={a.id} images={gallery} index={index} label={t("viewImage")} className={cn("block focus-visible:outline-solid focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring", tile)}>{img}</ImageLightbox>
                                            );
                                        })}
                                    </div>
                                )}
                                {files.map((a, fileIndex) => {
                                    const size = formatFileSize(a.size);
                                    const card = cn(
                                        "flex w-64 max-w-full min-w-0 items-center gap-3 rounded-2xl px-3 py-2.5 text-sm",
                                        !images.length && fileIndex === 0 && lift,
                                        mine ? "bg-primary text-primary-foreground" : "bg-muted text-foreground",
                                        !unsent && (mine ? "hover:bg-primary/90" : "hover:bg-muted/70"),
                                        !unsent && "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                                    );
                                    const inner = (
                                        <>
                                            <span className={cn("flex size-9 shrink-0 items-center justify-center rounded-full", mine ? "bg-primary-foreground/15" : "bg-background")}>
                                                <FileIcon name={a.name} className="size-4" />
                                            </span>
                                            <span className="flex min-w-0 flex-1 flex-col">
                                                <span className="truncate font-medium" title={a.name}>{a.name}</span>
                                                <span className="text-xs tabular-nums opacity-80">{size}</span>
                                            </span>
                                            {!unsent && <LuDownload aria-hidden="true" className="size-4 shrink-0 opacity-80" />}
                                        </>
                                    );
                                    // Same look, no link, until the message is sent (the route answers 404 before that).
                                    return unsent
                                        ? <div key={a.id} role="group" aria-disabled="true" aria-label={t("fileNotSent", { name: a.name, size })} className={card}>{inner}</div>
                                        : <a key={a.id} href={`/api/chat/attachments/${a.id}`} download aria-label={t("download", { name: a.name, size })} className={card}>{inner}</a>;
                                })}
                                {message.body && (
                                    // dark:bg-accent: muted is almost the card colour in dark mode, so the bubble disappeared.
                                    <div className={cn("min-w-0 max-w-full rounded-2xl px-3 py-2", !images.length && !files.length && lift, mine ? "bg-primary text-primary-foreground" : "bg-muted text-foreground dark:bg-accent")}>
                                        <MessageBody body={message.body} />
                                    </div>
                                )}
                            </div>
                        )}
                        {hasMenu && onReply && (
                            <Button type="button" size="icon-sm" variant="ghost" onClick={() => onReply(message)} aria-label={t("replyToMessage")} className={QUICK}><LuReply aria-hidden="true" /></Button>
                        )}
                        {hasMenu && canReact && (
                            <PopoverTrigger asChild>
                                <Button type="button" size="icon-sm" variant="ghost" aria-label={t("reactToMessage")} className={QUICK}><LuSmilePlus aria-hidden="true" /></Button>
                            </PopoverTrigger>
                        )}
                        {hasMenu && (
                            <DropdownMenu onOpenChange={(open) => open && setOpenedAt(Date.now())}>
                                {/* The trigger shows on hover or focus of the row; always where there is no hover (touch). */}
                                <DropdownMenuTrigger asChild>
                                    <Button size="icon-sm" variant="ghost" className="shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover/msg:opacity-100 focus-visible:opacity-100 data-[state=open]:bg-accent data-[state=open]:opacity-100 [@media(hover:none)]:opacity-100" aria-label={t("moreActions", { name: who(message.sender) })}>
                                        <LuEllipsis />
                                    </Button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent
                                    align={mine ? "end" : "start"}
                                    className="w-48"
                                    onCloseAutoFocus={(event) => {
                                        const chosen = afterMenu.current;
                                        afterMenu.current = null;
                                        if (!chosen) return;
                                        event.preventDefault();
                                        if (chosen === "react") setReacting(true);
                                        else if (chosen === "edit") onStartEdit(message);
                                        else onReply(message);
                                    }}
                                >
                                    {onReply && <DropdownMenuItem onSelect={() => { afterMenu.current = "reply"; }}><LuReply />{t("reply")}</DropdownMenuItem>}
                                    {canReact && <DropdownMenuItem onSelect={() => { afterMenu.current = "react"; }}><LuSmilePlus />{t("react")}</DropdownMenuItem>}
                                    {message.body && <DropdownMenuItem onSelect={copy}><LuCopy />{t("copy")}</DropdownMenuItem>}
                                    {(onReply || canReact || message.body) && <DropdownMenuSeparator />}
                                    {mine ? (
                                        <>
                                            {canEdit && <DropdownMenuItem onSelect={() => { afterMenu.current = "edit"; }}><LuPencil />{t("edit")}</DropdownMenuItem>}
                                            {canEdit && <DropdownMenuSeparator />}
                                            <DropdownMenuItem variant="destructive" onSelect={() => setConfirmUnsend(true)}><LuUndo2 />{t("unsend")}</DropdownMenuItem>
                                        </>
                                    ) : (
                                        <DropdownMenuItem variant="destructive" onSelect={() => setReporting(true)}><LuFlag />{t("report")}</DropdownMenuItem>
                                    )}
                                </DropdownMenuContent>
                            </DropdownMenu>
                        )}
                    </div>
                    </PopoverAnchor>
                    {canReact && (
                        <PopoverContent align={mine ? "end" : "start"} className="w-auto p-1">
                            <ReactionPicker onPick={(emoji) => { setReacting(false); onReact(message, emoji); }} />
                        </PopoverContent>
                    )}
                    </Popover>
                    {!message.deleted && message.reactions?.length > 0 && (
                        <ul className={cn("m-0 flex list-none flex-wrap gap-1 p-0", mine && "justify-end")} aria-label={t("reactions")}>
                            {message.reactions.map(({ emoji, count, userIds }) => {
                                const reacted = userIds.includes(meId);
                                const inner = (<><span aria-hidden={!canReact || undefined}>{emoji}</span><span aria-hidden={!canReact || undefined}>{count}</span></>);
                                return (
                                    <li key={emoji}>
                                        {canReact ? (
                                            <button
                                                type="button"
                                                aria-pressed={reacted}
                                                aria-label={t("reactionToggle", { emoji, count, reacted: reacted ? "yes" : "no" })}
                                                onClick={() => onReact(message, emoji)}
                                                className={cn(CHIP, "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", reacted ? "border-primary bg-primary-soft text-primary-ink" : "border-transparent bg-muted text-foreground hover:bg-accent dark:bg-accent dark:hover:bg-muted")}
                                            >{inner}</button>
                                        ) : (
                                            <span role="img" aria-label={t("reactionCount", { emoji, count })} className={cn(CHIP, "border-transparent bg-muted text-foreground dark:bg-accent")}>{inner}</span>
                                        )}
                                    </li>
                                );
                            })}
                        </ul>
                    )}
                </div>
            </div>
            {/* The time once per group; a message being sent, failed or edited keeps its own line. */}
            {(groupEnd || failure || message.status === "sending" || (message.editedAt && !message.deleted)) && (
                <p className={cn("mt-1 flex items-center gap-1.5 text-xs text-muted-foreground", mine ? "pr-3" : "pl-13")}>
                    {message.createdAt && <time dateTime={message.createdAt}>{formatRelative(message.createdAt, locale)}</time>}
                    {message.editedAt && !message.deleted && <span>{t("edited")}</span>}
                    {mine && !message.deleted && <Status message={message} others={others} failure={failure} onRetry={onRetry} onDiscard={onDiscard} />}
                </p>
            )}

            <AlertDialog open={confirmUnsend} onOpenChange={setConfirmUnsend}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>{t("unsendTitle")}</AlertDialogTitle>
                        <AlertDialogDescription>{t("unsendBody")}</AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>{tc("cancel")}</AlertDialogCancel>
                        <AlertDialogAction variant="destructive" onClick={() => onUnsend(message)}>{t("unsend")}</AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
            {!mine && <ReportDialog open={reporting} onOpenChange={setReporting} onConfirm={(reason) => onReport(message, reason)} />}
        </li>
    );
}

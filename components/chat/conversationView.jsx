'use client'

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { useRouter } from "@/i18n/navigation";
import { useSession } from "next-auth/react";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { useApp } from "@/contexts/appContext";
import { getOpenConversation, setOpenConversation } from "@/lib/chat/openConversation";
import { chatKeys } from "@/keys/chat.keys";
import { retryTransient } from "@/lib/queryTimes";
import { useEditMessage, useRecallMessage, useReportMessage, useSendMessage, useToggleReaction } from "@/mutations/chat.mutation";
import { useTeamAction } from "@/mutations/team.mutation";
import { chatQueries } from "@/queries/chat.query";
import { teamQueries } from "@/queries/team.query";
import { useChatOutboxStore } from "@/stores/chatOutboxStore";

import { CHAT_HEIGHT } from "@/components/chat/chatHeight";
import Composer from "@/components/chat/composer";
import InviteFriendsDialog from "@/components/chat/inviteFriendsDialog";
import MessageList, { EmptyThread, useLeaveWhenGone } from "@/components/chat/messageList";
import { TEAM_SIZE } from "@/components/chat/newTeamDialog";
import RenameTeamDialog from "@/components/chat/renameTeamDialog";
import RequestBanner, { BlockDialog, failAlert } from "@/components/chat/requestBanner";
import TeamAvatar from "@/components/chat/teamAvatar";
import TeamMembersDialog from "@/components/chat/teamMembersDialog";
import UserAvatar from "@/components/chat/userAvatar";
import { ErrorReload } from "@/components/ui/error";

import {
    AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
    AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/shadcn/alert-dialog";
import { Badge } from "@/components/shadcn/badge";
import { Button } from "@/components/shadcn/button";
import {
    DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/shadcn/dropdown-menu";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/shadcn/empty";
import { Skeleton } from "@/components/shadcn/skeleton";
import { Spinner } from "@/components/shadcn/spinner";

import { LuArrowLeft, LuBan, LuEllipsis, LuLogOut, LuPencil, LuUserPlus, LuUserRound, LuUsers } from "react-icons/lu";

// The pane fills the space below the navbar (CHAT_HEIGHT) and the thread scrolls inside it, keeping the composer in view.
// Phones: edge to edge with no border; the navbar's bottom line is the pane's top (a border here doubled it).
const PANE = `flex ${CHAT_HEIGHT} flex-col overflow-hidden rounded-lg border bg-card max-md:rounded-none max-md:border-0`;

const nameOf = (user, someone) => user?.nickname || user?.username || someone;
// The words the inbox uses for a message without text.
const previewOf = (m) => (m.body ? (m.body.includes("```") ? "[code]" : m.body.slice(0, 80)) : m.attachments?.some((a) => a.kind === "file") ? "[file]" : "[image]");

function ThreadHeader({ name, image, subtitle, team = false, children }) {
    const t = useTranslations("chat");
    return (
        <header className="flex items-center gap-3 border-b px-3 py-2.5">
            <Button asChild variant="ghost" size="icon-sm" className="md:hidden">
                <Link href="/messages" aria-label={t("view.back")}><LuArrowLeft aria-hidden="true" /></Link>
            </Button>
            {team ? <TeamAvatar /> : <UserAvatar name={name} image={image} />}
            <div className="min-w-0 flex-1">
                <div className="flex min-w-0 items-center gap-2">
                    <h2 className="truncate text-base font-semibold text-foreground">{name}</h2>
                    {team && <Badge variant="secondary" className="shrink-0">{t("teamBadge")}</Badge>}
                </div>
                {subtitle && <p className="truncate text-xs text-muted-foreground">{subtitle}</p>}
            </div>
            {children}
        </header>
    );
}

function PaneSkeleton() {
    return (
        <div className={PANE} aria-busy="true">
            <div className="flex items-center gap-3 border-b px-3 py-2.5">
                <Skeleton className="size-9 rounded-full" />
                <Skeleton className="h-4 w-40" />
            </div>
        </div>
    );
}

function HeaderMenu({ name, other }) {
    const t = useTranslations("chat.view");
    const [blocking, setBlocking] = useState(false);
    return (
        <>
            <DropdownMenu>
                <DropdownMenuTrigger asChild>
                    <Button size="icon-sm" variant="ghost" className="text-muted-foreground data-[state=open]:bg-accent" aria-label={t("moreActions", { name })}>
                        <LuEllipsis />
                    </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-56">
                    <DropdownMenuItem asChild>
                        <Link href={`/profile/${other.id}`}><LuUserRound />{t("viewProfile")}</Link>
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem variant="destructive" onSelect={() => setBlocking(true)}><LuBan />{t("block")}</DropdownMenuItem>
                </DropdownMenuContent>
            </DropdownMenu>
            <BlockDialog open={blocking} onOpenChange={setBlocking} name={name} userId={other.id} />
        </>
    );
}

/** Confirms leaving; a host is told who takes over (the earliest joined member, spec rule 7) or that the team ends. */
function LeaveTeamDialog({ open, onOpenChange, name, teamId, members, isHost }) {
    const t = useTranslations("chat");
    const router = useRouter();
    const { showAlert } = useApp();
    const { leave } = useTeamAction();
    const busy = leave.isPending;
    const next = members?.find((m) => m.role === "member");
    const confirm = () => leave.mutateAsync(teamId).then(() => { showAlert(200, t("view.left", { name })); router.replace("/messages"); }, failAlert(showAlert, t("somethingWrong")));

    return (
        <AlertDialog open={open} onOpenChange={(value) => !busy && onOpenChange(value)}>
            <AlertDialogContent>
                <AlertDialogHeader>
                    <AlertDialogTitle>{t("view.leaveTitle", { name })}</AlertDialogTitle>
                    <AlertDialogDescription>
                        {!isHost ? t("view.leaveMember") : next ? t("view.leaveNext", { name: next.username }) : t("view.leaveEnd")}
                    </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                    <AlertDialogCancel disabled={busy}>{t("cancel")}</AlertDialogCancel>
                    <AlertDialogAction variant="destructive" disabled={busy} onClick={confirm}>
                        {busy && <Spinner />}
                        {t("view.leave")}
                    </AlertDialogAction>
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialog>
    );
}

/** The team conversation's menu: Members and Leave for everyone; Invite friends and Rename team only for the host. */
function TeamMenu({ name, teamId, conversationId, meId, fallbackCount }) {
    const t = useTranslations("chat.view");
    const { status } = useSession();
    const members = useQuery(teamQueries.members(status, teamId)).data?.items;
    const [dialog, setDialog] = useState(null);   // "members" | "invite" | "rename" | "leave"
    const isHost = Boolean(members?.some((m) => m.role === "host" && m.id === meId));
    const count = members ? members.filter((m) => m.role !== "invited").length : fallbackCount;
    // Invitations hold places too (rule 2); only the host is sent them.
    const invited = members ? members.length - count : 0;
    const membersLabel = t("members", { count, size: TEAM_SIZE, invited });
    const dialogProps = (key) => ({ open: dialog === key, onOpenChange: (open) => setDialog(open ? key : null), teamId });

    return (
        <>
            <DropdownMenu>
                <DropdownMenuTrigger asChild>
                    <Button size="icon-sm" variant="ghost" className="text-muted-foreground data-[state=open]:bg-accent" aria-label={t("moreActions", { name })}>
                        <LuEllipsis />
                    </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-56">
                    <DropdownMenuItem onSelect={() => setDialog("members")}><LuUsers />{membersLabel}</DropdownMenuItem>
                    {isHost && <DropdownMenuItem onSelect={() => setDialog("invite")}><LuUserPlus />{t("invite")}</DropdownMenuItem>}
                    {isHost && <DropdownMenuItem onSelect={() => setDialog("rename")}><LuPencil />{t("rename")}</DropdownMenuItem>}
                    <DropdownMenuSeparator />
                    <DropdownMenuItem variant="destructive" onSelect={() => setDialog("leave")}><LuLogOut />{t("leaveTeam")}</DropdownMenuItem>
                </DropdownMenuContent>
            </DropdownMenu>
            <TeamMembersDialog {...dialogProps("members")} title={membersLabel} />
            {isHost && <InviteFriendsDialog {...dialogProps("invite")} />}
            {isHost && <RenameTeamDialog {...dialogProps("rename")} currentName={name} conversationId={conversationId} />}
            <LeaveTeamDialog {...dialogProps("leave")} name={name} members={members} isHost={isHost} />
        </>
    );
}

function CantSend() {
    const t = useTranslations("chat.view");
    return <p className="rounded-lg border bg-muted/50 px-4 py-3 text-sm text-muted-foreground">{t("cantSend")}</p>;
}

/** The open conversation: header, request banner, thread, typing line and composer. */
export default function ConversationView({ conversationId }) {
    const t = useTranslations("chat");
    const router = useRouter();
    const { showAlert } = useApp();
    const fail = failAlert(showAlert, t("somethingWrong"));
    const { data: session, status } = useSession();
    const meId = session?.user?.id;
    const query = useQuery({ ...chatQueries.conversation(conversationId), enabled: status === "authenticated", retry: retryTransient });
    const send = useSendMessage(conversationId);
    const edit = useEditMessage();
    const recall = useRecallMessage();
    const report = useReportMessage();
    const { toggle } = useToggleReaction(conversationId, meId);
    const [reply, setReply] = useState(null);   // { conversationId, id, senderId, senderName, preview }; ignored once the open conversation changes
    const [editing, setEditing] = useState(null);   // { conversationId, id, body }; ignored once the open conversation changes, and exclusive with reply
    const [editDraft, setEditDraft] = useState("");   // what is typed in the edit box, for the thread's preview
    const [failures, setFailures] = useState({});   // clientId -> { message, retryable }

    const gone = useLeaveWhenGone(query.error);

    // The message being edited was unsent (here or by realtime) or left the cache: there is nothing to save to.
    const queryClient = useQueryClient();
    useEffect(() => {
        if (!editing) return;
        const check = () => {
            const data = queryClient.getQueryData(chatKeys.messages(editing.conversationId));
            if (!data?.pages) return;
            const target = data.pages.flatMap((p) => p.items).find((m) => m.id === editing.id);
            if (!target || target.deleted) setEditing(null);
        };
        check();
        return queryClient.getQueryCache().subscribe(check);
    }, [editing, queryClient]);

    // Every way edit mode starts or ends (save, cancel, Esc, another conversation, unsent) clears the preview text, set during render so the old text never shows.
    const editingKey = editing?.conversationId === conversationId ? editing.id : null;
    const [seenEditKey, setSeenEditKey] = useState(editingKey);
    if (editingKey !== seenEditKey) {
        setSeenEditKey(editingKey);
        setEditDraft("");
    }

    // Tells the realtime handlers which thread the viewer is looking at, so its new messages do not count as unread.
    useEffect(() => {
        const release = () => { if (getOpenConversation() === conversationId) setOpenConversation(null); };
        const sync = () => (document.visibilityState === "visible" ? setOpenConversation(conversationId) : release());
        sync();
        document.addEventListener("visibilitychange", sync);
        return () => { document.removeEventListener("visibilitychange", sync); release(); };
    }, [conversationId]);

    if (status === "loading" || query.isPending || gone) return <PaneSkeleton />;
    if (query.isError) return <ErrorReload data={query.error} refetch={() => query.refetch()} title={t("view.loadError")} />;

    const conversation = query.data;
    const replyTo = reply?.conversationId === conversationId ? reply : null;
    const editingNow = editing?.conversationId === conversationId ? editing : null;
    const name = conversation.title || t("row.conversation");
    const me = conversation.members.find((m) => m.id === meId);
    const other = conversation.kind === "direct" ? conversation.members.find((m) => m.id !== meId) : null;
    // A pending member means a request: no images until it is accepted (server rule).
    const isRequest = conversation.members.some((m) => m.state === "pending");
    const sender = me ? { id: me.id, username: me.username, nickname: me.nickname, image: me.image } : { id: meId };

    const deliver = (input) => send.mutateAsync({ ...input, sender }).then(
        () => setFailures(({ [input.clientId]: _done, ...rest }) => rest),
        (error) => {
            // 403: refused for good, so no Retry. 404: the conversation is gone for this member.
            setFailures((f) => ({ ...f, [input.clientId]: { retryable: error?.status !== 403, message: error?.status === 403 ? t("view.cantSend") : undefined } }));
            if (error?.status === 404) { fail(error); router.replace("/messages"); }
            throw error;
        },
    );

    const discard = ({ clientId }) => {
        useChatOutboxStore.getState().removeUnsent(conversationId, clientId);
        setFailures(({ [clientId]: _gone, ...rest }) => rest);
    };

    // Resolves once the send settles; rejects only on 422 so the composer gets its text back (spec section 10).
    // The reply clears with the text, and comes back with it on a 422.
    const onSubmit = ({ body, attachmentIds, attachments }) => {
        const clientId = crypto.randomUUID();
        const quote = replyTo;
        setReply(null);
        const quoted = quote && { replyToId: quote.id, replyTo: { id: quote.id, senderId: quote.senderId, senderName: quote.senderName, preview: quote.preview, deleted: false } };
        return deliver({ clientId, body, attachmentIds, attachments, ...quoted }).catch((error) => {
            if (error?.status !== 422) return;
            discard({ clientId });
            setReply((current) => current ?? quote);
            throw error;
        });
    };

    // Rejects after the toast so the composer stays in edit mode with the typed text.
    const onSaveEdit = (body) => edit.mutateAsync({ conversationId, messageId: editingNow.id, body }).then(
        () => setEditing(null),
        (error) => { fail(error); throw error; },
    );

    const handlers = {
        canReact: me?.state === "accepted",
        // A pending member can reply (sending accepts the request); only a member who can send gets Reply.
        onReply: conversation.canSend ? (m) => { setEditing(null); setReply({ conversationId, id: m.id, senderId: m.sender?.id, senderName: nameOf(m.sender, t("someone")), preview: previewOf(m) }); } : undefined,
        onReact: (m, emoji) => toggle({ messageId: m.id, emoji }, { onError: fail }),
        onRetry: (m) => deliver({ clientId: m.clientId, body: m.body, attachmentIds: m.attachmentIds ?? [] }).catch(() => { }),
        onDiscard: discard,
        // Like Reply, only where the composer shows (it hosts the edit).
        onStartEdit: conversation.canSend ? (m) => { setReply(null); setEditing({ conversationId, id: m.id, body: m.body }); } : undefined,
        onUnsend: (m) => recall.mutateAsync({ conversationId, messageId: m.id }).catch(fail),
        onReport: (m, reason) => report.mutateAsync({ messageId: m.id, reason })
            .then(() => showAlert(200, t("view.reportThanks")), fail),
    };

    return (
        <div className={PANE}>
            <ThreadHeader name={name} image={conversation.image} team={conversation.kind === "team"} subtitle={conversation.kind === "direct" ? undefined : t("view.memberCount", { count: conversation.members.length })}>
                {other && <HeaderMenu name={name} other={other} />}
                {conversation.kind === "team" && conversation.teamId && (
                    <TeamMenu name={name} teamId={conversation.teamId} conversationId={conversationId} meId={meId} fallbackCount={conversation.members.length} />
                )}
            </ThreadHeader>
            {me?.state === "pending" && (
                <div className="px-3 pt-3">
                    <RequestBanner conversationId={conversationId} name={name} otherId={other?.id} />
                </div>
            )}
            <MessageList conversation={conversation} meId={meId} failures={failures} editing={editingNow && { id: editingNow.id, body: editingNow.body, draft: editDraft }} onCancelEdit={() => setEditing(null)} {...handlers} />
            <div className="flex flex-col gap-1 px-3 pt-2 pb-3">
                {conversation.canSend
                    ? <Composer conversationId={conversationId} imagesAllowed={!isRequest} optimistic replyTo={replyTo} onCancelReply={() => setReply(null)} editing={editingNow} onSaveEdit={onSaveEdit} onCancelEdit={() => setEditing(null)} onEditDraftChange={setEditDraft} onSubmit={onSubmit} />
                    : <CantSend />}
            </div>
        </div>
    );
}

/**
 * /messages/new?to=: an empty thread with `recipient` (public profile fields). The first send goes by
 * toUserId; the server reuses the direct conversation if one exists, so either way it opens the result.
 */
export function NewConversationView({ recipient }) {
    const t = useTranslations("chat.view");
    const router = useRouter();
    const send = useSendMessage(undefined);
    const attempt = useRef(null);   // { body, clientId }: a resend of the same text keeps its clientId

    if (!recipient) {
        return (
            <Empty className="h-full border border-dashed">
                <EmptyHeader>
                    <EmptyMedia variant="icon"><LuUsers aria-hidden="true" /></EmptyMedia>
                    <EmptyTitle>{t("chooseSomeone")}</EmptyTitle>
                    <EmptyDescription>{t("chooseSomeoneBody")}</EmptyDescription>
                </EmptyHeader>
                <EmptyContent>
                    <Button asChild variant="outline" size="sm"><Link href="/contact">{t("findPeople")}</Link></Button>
                </EmptyContent>
            </Empty>
        );
    }

    const name = recipient.nickname || recipient.username;
    const onSubmit = async ({ body }) => {
        if (attempt.current?.body !== body) attempt.current = { body, clientId: crypto.randomUUID() };
        const { conversation } = await send.mutateAsync({ clientId: attempt.current.clientId, body, toUserId: recipient.id });
        router.replace(`/messages/${conversation.id}`);
    };

    return (
        <div className={PANE}>
            <ThreadHeader name={name} image={recipient.image} subtitle={`@${recipient.username}`} />
            <div className="flex min-h-0 flex-1 flex-col overflow-y-auto p-4"><EmptyThread /></div>
            <div className="px-3 pt-2 pb-3">
                <Composer onSubmit={onSubmit} />
            </div>
        </div>
    );
}

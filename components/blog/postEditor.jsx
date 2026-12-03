"use client";

import { useDeferredValue, useEffect, useMemo, useReducer, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { useLocale, useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { useRouter } from "@/i18n/navigation";
import { useQuery } from "@tanstack/react-query";

import { Button } from "@/components/shadcn/button";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/shadcn/field";
import { Skeleton } from "@/components/shadcn/skeleton";
import { Textarea } from "@/components/shadcn/textarea";

import CoverPicker from "@/components/blog/coverPicker";
import EditorPanel, { useEditorPanel } from "@/components/blog/editorPanel";
import EditorToolbar, { ModeTabs } from "@/components/blog/editorToolbar";
import ReadinessBar from "@/components/blog/readinessBar";
import EditorTopBar from "@/components/blog/editorTopBar";
import { useMajorLabel } from "@/components/blog/majorLabel";
import ConflictDialog from "@/components/blog/conflictDialog";
import PublishConfirm from "@/components/blog/publishConfirm";
import ReadinessCard from "@/components/blog/readinessCard";
import ScheduleDialog from "@/components/blog/scheduleDialog";
import RecoveryBanner from "@/components/blog/recoveryBanner";
import RevisionHistory from "@/components/blog/revisionHistory";
import { UNSAVED, draftHandoff, useDraftAutosave } from "@/components/blog/useDraftAutosave";
import { EDITOR_FRAME, READING_PROSE, formatScheduleTime } from "@/components/blog/shared";
import { cn } from "@/lib/utils";
import { ErrorReload } from "@/components/ui/error";
import { announceRewards } from "@/components/ui/level";
import { useApp } from "@/contexts/appContext";
import { readiness } from "@/lib/blog/readiness.mjs";
import { MAJOR_SLUGS, isMajor, majorClass, majorDot, toggleMajor } from "@/lib/blog/majors.mjs";
import { BLOG_LIMITS, extractImageUrls } from "@/lib/blog/text.mjs";
import { applyMarkdown } from "@/lib/blog/markdownInsert.mjs";
import { canRedo, canUndo, historyReducer } from "@/lib/blog/editHistory.mjs";
import { retryTransient } from "@/lib/queryTimes";
import { useCancelSchedule, useCommitPost, useUploadBlogImage } from "@/mutations/blog.mutation";
import { blogQueries } from "@/queries/blog.query";

import { LuCheck } from "react-icons/lu";

// Loaded on the Preview tab only, so the editor's first paint does not include the Markdown stack.
const BlogMarkdown = dynamic(() => import("@/components/blog/markdown"), { loading: () => <Skeleton className="h-40 w-full" /> });

// Inlined at build time by next.config.js, same as portableTextRenderer.
const MEDIA_ORIGINS = (process.env.NEXT_PUBLIC_MEDIA_ORIGINS || "https://res.cloudinary.com").split(",");

const MAX_TAGS = BLOG_LIMITS.tags;
// A topic toggle: 32px drawn, a 40px tap area; a picked one wears its major's colours and a check, not colour alone.
const MAJOR_CHIP = "relative inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-sm font-medium outline-none transition-colors after:absolute after:inset-x-0 after:-inset-y-1 focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50";
// The side column is a stack of cards, as in the reference layout.
const CARD = "rounded-xl border bg-card p-4";
const EDITOR_COLUMNS = "lg:grid-cols-[minmax(0,1fr)_22rem] xl:grid-cols-[minmax(0,1fr)_24rem]";
// The writing column is a paper sheet on the muted page, so the doc reads apart from the background.
// Below sm it goes edge to edge with no border: a phone has no width to spend on a frame around it.
const SHEET = "flex min-h-[70vh] w-full min-w-0 flex-col bg-card p-4 max-sm:-mx-4 max-sm:w-auto sm:rounded-xl sm:border sm:p-8 lg:p-10";
const PAGE = "flex-1 bg-card sm:bg-muted/60 sm:py-6 lg:py-8";
const NOTICE = "rounded-xl border border-warning/20 bg-warning-soft p-4 text-sm text-warning";
const placeholder = (n) => `![Uploading… ${n}]()`;   // i18n-ignore: transient Markdown token, replaced when the upload ends
// The server prefixes zod issues with their field path ("tags.0: Invalid tag"); the author only needs the message.
// One toast for a draft the server will not take, however many times it is reported.
const BLOCKED_TOAST = { id: "blog-draft-blocked" };
const errorText = (error, fallback) => (error?.message || fallback).replace(/^(title|tags|body|submit|appealReason)(\.\d+)?: /, "");

// The undo history plus two upload steps:
// - "edit": a functional body change (the placeholder going in) applied to the newest text, as its own entry;
// - "upload": the placeholder becomes `text` in every entry, so undo/redo never brings it back. When the text no
//   longer has it (undone or deleted), `text` goes in at `caret` (or the end) as a new entry.
function editReducer(state, action) {
    if (action.type === "edit") {
        const body = action.fn(state.present.body);
        return body === state.present.body ? state : historyReducer(state, { type: "commit", entry: { ...state.present, body, at: action.at } });
    }
    if (action.type !== "upload") return historyReducer(state, action);
    const { token, text } = action;
    // A function replacer: `$&` and friends in a URL must not be read as patterns.
    const swap = (entry) => (entry.body.includes(token) ? { ...entry, body: entry.body.replace(token, () => text) } : entry);
    const next = { ...state, past: state.past.map(swap), future: state.future.map(swap) };
    const { body } = state.present;
    if (body.includes(token)) return { ...next, present: swap(state.present) };
    if (!text) return next;
    const at = Math.min(action.caret ?? body.length, body.length);
    return historyReducer(next, { type: "commit", entry: { ...state.present, body: body.slice(0, at) + text + body.slice(at), at: action.at } });
}

// The draft the editor opens with: the server's working draft (or a /blog/new handoff), else an empty one.
function openingDraft(post) {
    const source = post?.draft ?? post ?? {};
    return {
        title: source.title || "",
        // A textarea hands back LF, so a stored CRLF body is normalised up front; otherwise loading would read as an edit.
        body: (source.body || "").replace(/\r\n?/g, "\n"),
        // A tag that is not a major (from before the majors) would only fail the save, so it is left out.
        tags: (source.tags || []).filter(isMajor),
        coverUrl: source.coverUrl ?? null,
        version: post?.draft?.version ?? 0,
        savedAt: post?.draft?.savedAt ?? null,
    };
}

// `handedOff`: the form opened from a draft just created on /blog/new.
function Form({ post, trusted, handedOff = false }) {
    const t = useTranslations("blog.editor");
    const locale = useLocale();
    const router = useRouter();
    const { showAlert } = useApp();
    const commit = useCommitPost();
    const cancelSchedule = useCancelSchedule();
    const upload = useUploadBlogImage();
    const titleRef = useRef(null);
    const textareaRef = useRef(null);
    const fileRef = useRef(null);
    const uploadCount = useRef(0);

    const [initial] = useState(() => openingDraft(post));
    const [history, dispatch] = useReducer(editReducer, initial, (draft) => ({
        past: [], future: [], present: { title: draft.title, body: draft.body, selStart: 0, selEnd: 0, at: 0 },
    }));
    const { title, body } = history.present;
    const [tags, setTags] = useState(initial.tags);
    const majorLabel = useMajorLabel();
    const [coverUrl, setCoverUrl] = useState(initial.coverUrl);
    const [coverUploading, setCoverUploading] = useState(false);
    const noticed = (!!post && ["rejected", "hidden"].includes(post.status)) || (post?.status === "pending" && !!post.appealedAt);
    const panel = useEditorPanel(noticed);
    const [appealReason, setAppealReason] = useState("");
    const [uploading, setUploading] = useState(0);
    const [errors, setErrors] = useState({});
    const [tab, setTab] = useState("write");
    const [historyOpen, setHistoryOpen] = useState(false);
    const [historyBusy, setHistoryBusy] = useState(false);
    const historyButtonRef = useRef(null);
    const historyBarRef = useRef(null);
    // Two buttons open the history (toolbar from lg, readiness bar below it): focus returns to whichever is on screen.
    const [historyReturn] = useState(() => ({ get current() { return [historyButtonRef.current, historyBarRef.current].find((el) => el?.offsetParent) ?? null; } }));
    const [committedVersion, setCommittedVersion] = useState(post?.draft?.committedVersion ?? 0);
    const clearError = (key) => setErrors((current) => (current[key] ? { ...current, [key]: undefined } : current));

    // The first keystroke on /blog/new creates the draft; the edit page then takes it over (useDraftAutosave hands it on).
    // The first save on /blog/new only rewrites the address (Next keeps native history calls in step with its router):
    // a navigation would mount the edit page and drop the caret mid-word. A reload then opens /blog/edit/<id>.
    const autosave = useDraftAutosave({
        postId: post?.id ?? null,
        initialDraft: initial,
        onCreated: (id) => window.history.replaceState(null, "", `${window.location.pathname.replace(/\/blog\/new\/?$/, `/blog/edit/${id}`)}${window.location.search}`),
    });
    const { change, flush, saveNow, resolveConflict, blockedReason } = autosave;
    useEffect(() => { change({ title, body, tags, coverUrl }); }, [change, title, body, tags, coverUrl]);
    useEffect(() => {
        if (blockedReason) showAlert(blockedReason.status || 500, errorText(blockedReason, t("notSaved")), undefined, BLOCKED_TOAST);
    }, [blockedReason, showAlert, t]);

    const appealing = post?.status === "hidden" && !post.appealedAt;
    // A pending post with appealedAt is the appeal under review; the server answers 409 to any save on it.
    const underAppeal = post?.status === "pending" && !!post.appealedAt;
    const locked = (post?.status === "hidden" && !!post.appealedAt) || underAppeal;
    const status = post?.status || "draft";
    // Committed and staying put: a save keeps the status (and a scheduled post its time).
    const live = ["published", "scheduled", "archived"].includes(status);
    // Only a post never published can be scheduled; a scheduled one can move or drop its time.
    const schedulable = !locked && !appealing && ["draft", "rejected", "scheduled"].includes(status);
    // The first time a post goes out, the author confirms a summary first.
    const firstPublish = ["draft", "rejected"].includes(status) && !post?.publishedAt;
    const [confirming, setConfirming] = useState(false);
    const [scheduling, setScheduling] = useState(false);
    const pending = commit.isPending || cancelSchedule.isPending;
    // A commit sent mid-upload would miss the new image or cover.
    const busy = pending || uploading > 0 || coverUploading;
    const submitLabel = appealing ? t("sendAppeal") : live ? t("saveChanges") : trusted ? t("publish") : t("submitForReview");
    const submitHint = appealing ? t("hintAppeal")
        : status === "scheduled" ? t("hintScheduled")
            : status === "archived" ? t("hintArchived")
                : live ? t("hintLive")
                    : trusted ? t("hintTrusted")
                        : t("hintReview");

    const pickMajor = (slug) => {
        const next = toggleMajor(tags, slug, MAX_TAGS);
        setTags(next);
        if (next.length) clearError("tags");
    };

    // The newest history, for code that runs after an await (an upload ending).
    const historyRef = useRef(history);
    useEffect(() => { historyRef.current = history; });
    // An upload ends: its placeholder becomes `text`. True when the placeholder was gone and `text` went in at the caret.
    const finishUpload = (token, text) => {
        const lost = !historyRef.current.present.body.includes(token);
        dispatch({ type: "upload", token, text, caret: textareaRef.current?.selectionStart ?? null, at: Date.now() });
        return lost && !!text;
    };

    const uploadImage = async (file) => {
        const area = textareaRef.current;
        const at = area ? area.selectionStart : body.length;
        const token = placeholder(++uploadCount.current);
        dispatch({ type: "edit", fn: (current) => current.slice(0, at) + token + current.slice(at), at: Date.now() });
        setUploading((n) => n + 1);
        try {
            const { url } = await upload.mutateAsync(file);
            if (finishUpload(token, `![image](${url})`)) showAlert(200, t("imageAtCaret"));
        } catch (error) {
            finishUpload(token, "");
            showAlert(error?.status || 500, error?.message || t("imageNotUploaded"));
        } finally {
            setUploading((n) => n - 1);
        }
    };

    const uploadCover = async (file) => {
        setCoverUploading(true);
        try {
            const { url } = await upload.mutateAsync(file);
            setCoverUrl(url);
        } catch (error) {
            showAlert(error?.status || 500, error?.message || t("imageNotUploaded"));
        } finally {
            setCoverUploading(false);
        }
    };

    // readiness() parses the Markdown, so it follows a deferred body, not every keystroke.
    const deferredBody = useDeferredValue(body);
    const deferredTitle = useDeferredValue(title);
    const result = useMemo(() => readiness({ title: deferredTitle, tags, body: deferredBody, coverUrl }), [deferredTitle, tags, deferredBody, coverUrl]);
    const bodyImages = useMemo(() => extractImageUrls(deferredBody), [deferredBody]);

    // Below lg the title and body sit behind the Sheet, so it closes first; tags and cover live in it and stay.
    // Body checks (headings, words, codeLang) need the textarea, which only the Write tab mounts.
    const onFix = (id) => {
        const target = { title: "post-title", tags: "post-tags", image: "post-cover" }[id];
        // The title field, like the body, is only on the Write tab.
        if (id !== "tags" && id !== "image") setTab("write");
        if (!panel.desktop && id !== "tags" && id !== "image") panel.setSheet(false);
        requestAnimationFrame(() => (target ? document.getElementById(target) : textareaRef.current)?.focus());
    };

    // Ctrl/Cmd+S anywhere on the page is a manual save (a checkpoint revision), never the browser's Save page.
    useEffect(() => {
        if (locked) return;
        const onSave = (event) => {
            if (!(event.ctrlKey || event.metaKey) || event.altKey || event.key.toLowerCase() !== "s") return;
            event.preventDefault();
            saveNow({ checkpoint: true });
        };
        window.addEventListener("keydown", onSave);
        return () => window.removeEventListener("keydown", onSave);
    }, [locked, saveNow]);

    // Undo/redo, then the caret back where that text was edited, in whichever field changed.
    const step = (type) => {
        const target = type === "undo" ? history.past.at(-1) : history.future[0];
        if (!target || locked) return;
        dispatch({ type });
        const field = target.title !== title ? titleRef.current : textareaRef.current;
        requestAnimationFrame(() => {
            field?.focus();
            field?.setSelectionRange(target.selStart, target.selEnd);
        });
    };
    // Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z and Ctrl+Y in the title and body: the editor's history replaces the browser's.
    const onHistoryKey = (event) => {
        if (!(event.ctrlKey || event.metaKey) || event.altKey) return false;
        const key = event.key.toLowerCase();
        const type = key === "z" ? (event.shiftKey ? "redo" : "undo") : key === "y" && event.ctrlKey ? "redo" : null;
        if (!type) return false;
        event.preventDefault();
        step(type);
        return true;
    };
    // selStart is the caret of the field being typed in, which is what the history coalesces on.
    // A paste or a drop is its own undo step, never merged into the typing around it.
    const typed = (event, next) => dispatch({
        type: /^insertFrom(Paste|Drop)/.test(event.nativeEvent?.inputType ?? "") ? "commit" : "type",
        entry: { ...next, selStart: event.target.selectionStart, selEnd: event.target.selectionEnd, at: Date.now() },
    });

    // A Markdown button: rewrite the body, then give the writer back the caret or the placeholder to type over.
    const format = (action) => {
        const area = textareaRef.current;
        if (!area || locked) return;
        const next = applyMarkdown(action, body, area.selectionStart, area.selectionEnd);
        dispatch({ type: "commit", entry: { title, body: next.text, selStart: next.start, selEnd: next.end, at: Date.now() } });
        requestAnimationFrame(() => {
            area.focus();
            area.setSelectionRange(next.start, next.end);
        });
    };

    const onKeyDown = (event) => {
        if (onHistoryKey(event)) return;
        if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
        const action = { b: "bold", k: "link" }[event.key.toLowerCase()];
        if (!action) return;
        event.preventDefault();
        format(action);
    };

    const onPaste = (event) => {
        const file = [...event.clipboardData.files].find((item) => item.type.startsWith("image/"));
        if (!file) return;
        event.preventDefault();
        uploadImage(file);
    };

    const onFile = (event) => {
        const file = event.target.files?.[0];
        event.target.value = "";
        if (file) uploadImage(file);
    };

    // Restoring a local copy or taking the server's is one undo step; tags and cover follow, outside the history.
    const load = (content) => {
        dispatch({ type: "commit", entry: { title: content.title || "", body: content.body || "", selStart: 0, selEnd: 0, at: Date.now() } });
        setTags((content.tags || []).filter(isMajor));
        setCoverUrl(content.coverUrl ?? null);
    };
    // A restore is already on the server: the queue takes its version, and the editor loads it as one undo step.
    const onRestored = (draft) => {
        autosave.adopt(draft);
        load(draft);
    };
    const openHistory = async () => {
        // The restore is checked against the server's version, so the draft catches up first.
        setHistoryBusy(true);
        try { await flush(); } finally { setHistoryBusy(false); }
        setHistoryOpen(true);
    };
    // Asked right before a restore: the version the server now holds, or null while something typed is still unsaved.
    const beforeRestore = async () => {
        const state = await flush();
        return UNSAVED.has(state.status) ? null : state.version;
    };
    const onResolveConflict = (choice) => {
        const server = resolveConflict(choice);
        if (server) load(server);
    };

    // Missing fields are reported on the field, and the first one takes focus; toasts are for server errors.
    const fieldsReady = () => {
        const missing = {
            ...(!title.trim() && { title: t("addTitle") }),
            ...(!tags.length && { tags: t("addTag") }),
            ...(appealing && !appealReason.trim() && { appeal: t("explainAppeal") }),
        };
        setErrors(missing);
        const first = missing.title ? "post-title" : missing.tags ? "post-tags" : missing.appeal ? "post-appeal" : null;
        if (!first) return true;
        // Tags and appeal live in the panel, which may be closed.
        // The title field is only on the Write tab; from Preview it mounts first.
        if (first === "post-title" && tab === "write") document.getElementById(first)?.focus();
        else {
            if (first === "post-title") setTab("write");
            else panel.show();
            requestAnimationFrame(() => document.getElementById(first)?.focus());
        }
        return false;
    };

    // `scheduleAt`: an ISO time from the schedule dialog. `confirmed`: the first-publish summary was accepted.
    const save = async (submit, { scheduleAt = null, confirmed = false } = {}) => {
        if (!fieldsReady()) return;

        // What gets committed is the server's draft, so it catches up first.
        const draft = await flush();
        if (draft.status !== "saved" && draft.status !== "idle") {
            // A conflict has its own dialog; anything else says why nothing was sent.
            if (draft.status !== "conflict") showAlert(draft.error?.status || 500, errorText(draft.error, t("notSaved")), undefined, BLOCKED_TOAST);
            return;
        }
        if (submit && !scheduleAt && firstPublish && !confirmed) return setConfirming(true);
        // The publish toast replaces the plain alert when the server paid EXP.
        const announce = (result, alert) => result?.rewards
            ? announceRewards(result.rewards, { title: t("published"), id: `blog-published:${result.id}` })
            : showAlert(200, alert);
        commit.mutate({
            id: draft.id,
            expectedVersion: draft.version,
            submit,
            ...(appealing ? { appealReason: appealReason.trim() } : {}),
            ...(scheduleAt ? { scheduleAt } : {}),
        }, {
            onSuccess: (result) => {
                setConfirming(false);
                setScheduling(false);
                setCommittedVersion(result?.version ?? draft.version);
                announce(result, appealing ? t("appealSent") : scheduleAt && result?.status === "scheduled" ? t("scheduled")
                    : scheduleAt && result?.status === "pending" ? t("scheduledForReview", { time: formatScheduleTime(scheduleAt, locale) })
                    : live ? t("changesSaved") : submit ? t("submitted") : t("draftSaved"));
                if (submit || scheduleAt) router.push("/blog/me");
            },
            onError: (error) => showAlert(error?.status || 500, errorText(error, t("notSaved"))),
        });
    };
    const openSchedule = () => { if (fieldsReady()) setScheduling(true); };
    const onCancelSchedule = () => cancelSchedule.mutate({ id: autosave.id ?? post.id }, {
        onSuccess: () => showAlert(200, t("scheduleCancelled")),
        onError: (error) => showAlert(error?.status || 500, errorText(error, t("notSaved"))),
    });

    const wordCount = body.split(/\s+/).filter(Boolean).length;

    return (
        <form className="flex min-h-dvh w-full min-w-0 flex-col bg-background" onSubmit={(event) => event.preventDefault()} aria-busy={pending}>
            <EditorTopBar
                title={title}
                status={status}
                save={{
                    status: autosave.status, savedAt: autosave.savedAt, onRetry: () => flush(),
                    reason: autosave.status === "invalid" ? (body.length > BLOG_LIMITS.body ? t("tooLong") : errorText(autosave.error, t("notSaved"))) : null,
                }}
                unpublished={!!post?.publishedAt && committedVersion > 0 && autosave.version > committedVersion}
                primaryLabel={submitLabel}
                onPrimary={locked ? undefined : () => save(!live)}
                onSaveDraft={locked || appealing || live ? undefined : () => saveNow({ checkpoint: true })}
                busy={busy}
                pending={pending}
                dirty={UNSAVED.has(autosave.status)}
                nowLabel={trusted ? t("publishNow") : submitLabel}
                onSchedule={schedulable ? openSchedule : undefined}
                scheduledAt={post?.scheduledAt}
                onCancelSchedule={onCancelSchedule}
            />
            <ConflictDialog conflict={autosave.conflict} onResolve={onResolveConflict} />
            <ScheduleDialog
                open={scheduling}
                onOpenChange={setScheduling}
                initial={post?.scheduledAt ?? null}
                needsReview={!trusted}
                busy={busy}
                onConfirm={(scheduleAt) => save(true, { scheduleAt })}
            />
            <PublishConfirm
                open={confirming}
                onOpenChange={setConfirming}
                title={title}
                tags={tags}
                cover={coverUrl ?? bodyImages[0] ?? null}
                score={result.score}
                confirmLabel={submitLabel}
                busy={busy}
                onConfirm={() => save(true, { confirmed: true })}
            />
            <EditorToolbar
                onAction={format}
                onUndo={() => step("undo")}
                onRedo={() => step("redo")}
                canUndo={canUndo(history)}
                canRedo={canRedo(history)}
                onImage={() => fileRef.current?.click()}
                tab={tab}
                onTabChange={setTab}
                disabled={locked}
                uploading={uploading > 0}
                panelOpen={panel.open}
                onTogglePanel={panel.toggle}
                onHistory={autosave.id ? openHistory : undefined}
                historyRef={historyButtonRef}
                historyBusy={historyBusy}
            />
            {autosave.id && (
                <RevisionHistory
                    postId={autosave.id}
                    open={historyOpen}
                    onOpenChange={setHistoryOpen}
                    currentBody={body}
                    expectedVersion={autosave.version}
                    onRestored={onRestored}
                    onConflict={autosave.enterConflict}
                    beforeRestore={beforeRestore}
                    readOnly={locked}
                    returnFocusRef={historyReturn}
                />
            )}
            <input ref={fileRef} type="file" accept="image/*" className="sr-only" tabIndex={-1} aria-hidden="true" onChange={onFile} />

            <main className={PAGE}>
                <h1 className="sr-only">{post ? t("editTitle") : t("newPost")}</h1>
                <div className={cn(EDITOR_FRAME, "pt-3 pb-1 md:hidden")}>
                    <ModeTabs tab={tab} onTabChange={setTab} full />
                </div>
                {/* Same container as the toolbar, so its controls and the doc column share a left edge. */}
                <div className={cn(EDITOR_FRAME, "grid items-start gap-6", panel.desktop && panel.open && EDITOR_COLUMNS)}>
                    <div className={SHEET}>
                        {/* The sheet fills its column; the text inside keeps a readable measure. */}
                        <div className="mx-auto flex w-full max-w-[52rem] min-w-0 flex-1 flex-col gap-5 break-words">
                            {/* Not after the /blog/new handoff: the local copy is the text already on screen. */}
                            {!locked && !handedOff && (
                                <RecoveryBanner storageKey={post?.id ?? "new"} server={initial} onRestore={load} onDone={() => requestAnimationFrame(() => textareaRef.current?.focus())} />
                            )}
                            {tab === "write" ? (
                                <Field>
                                    <FieldLabel htmlFor="post-title" className="sr-only">{t("title")}</FieldLabel>
                                    <Textarea
                                        ref={titleRef}
                                        id="post-title"
                                        rows={1}
                                        className="min-h-0 resize-none rounded-none border-0 bg-transparent px-0 py-0 text-2xl leading-tight font-bold tracking-tight shadow-none md:text-3xl focus-visible:ring-0 dark:bg-transparent"
                                        value={title}
                                        maxLength={150}
                                        placeholder={t("titlePlaceholder")}
                                        disabled={locked}
                                        aria-invalid={errors.title ? true : undefined}
                                        aria-describedby={errors.title ? "post-title-help post-title-error" : "post-title-help"}
                                        onChange={(event) => { typed(event, { title: event.target.value.replace(/\n/g, " "), body }); clearError("title"); }}
                                        onKeyDown={(event) => {
                                            if (onHistoryKey(event) || event.key !== "Enter") return;
                                            event.preventDefault();
                                            textareaRef.current?.focus();
                                        }}
                                    />
                                    {/* Help first, so it does not move when an error appears under it. */}
                                    <FieldDescription id="post-title-help" className="tabular-nums">{title.length}/150</FieldDescription>
                                    {errors.title && <FieldError id="post-title-error">{errors.title}</FieldError>}
                                </Field>
                            ) : title.trim() && (
                                // The post page's title style; an h2 because the page already has its h1.
                                <h2 className="text-[1.75rem] leading-tight font-semibold tracking-tight text-balance text-foreground sm:text-4xl lg:text-[2.75rem]">{title}</h2>
                            )}

                            {tab === "write" ? (
                                // Borderless and growing with its text (the base Textarea sizes to content): the page scrolls, not the box.
                                <Textarea
                                    ref={textareaRef}
                                    aria-label={t("bodyLabel")}
                                    aria-describedby="post-body-help"
                                    className="min-h-[50vh] resize-none rounded-none border-0 bg-transparent px-0 py-0 font-mono leading-relaxed shadow-none focus-visible:ring-0 dark:bg-transparent"
                                    value={body}
                                    placeholder={t("bodyPlaceholder")}
                                    disabled={locked}
                                    onChange={(event) => typed(event, { title, body: event.target.value })}
                                    onKeyDown={onKeyDown}
                                    onPaste={onPaste}
                                />
                            ) : (
                                <div className="min-h-[50vh]">
                                    {/* Same size and column as the post page, so the preview is what readers get. */}
                                    {body.trim() ? <BlogMarkdown body={body} origins={MEDIA_ORIGINS} className={READING_PROSE} /> : <p className="text-sm text-muted-foreground">{t("nothingToPreview")}</p>}
                                </div>
                            )}
                            {/* Right under the writing area, so it never floats away from a short body. */}
                            <div className="flex flex-col gap-2 border-t pt-3 text-xs text-muted-foreground">
                                <p id="post-body-help" className="flex flex-wrap justify-between gap-x-4 tabular-nums">
                                    <span>{t("shortcuts")}</span>
                                    <span>{t("stats", { words: wordCount, minutes: Math.max(1, Math.ceil(wordCount / 200)) })}</span>
                                </p>
                                {locked ? (
                                    <div>
                                        <Button asChild variant="outline">
                                            <Link href="/blog/me">{t("backToMine")}</Link>
                                        </Button>
                                    </div>
                                ) : (
                                    <p>{submitHint}</p>
                                )}
                            </div>
                        </div>
                    </div>
                    <EditorPanel panel={panel}>
                        {post?.status === "rejected" && post.rejectReason && (
                            <p role="status" className={NOTICE}>
                                {t("rejected", { reason: post.rejectReason })}
                            </p>
                        )}
                        {post?.status === "hidden" && (
                            <p role="status" className={NOTICE}>
                                {t("hidden", { hasReason: post.hiddenReason ? "yes" : "no", reason: post.hiddenReason ?? "", used: locked ? "yes" : "no" })}
                            </p>
                        )}
                        {underAppeal && (
                            <p role="status" className={NOTICE}>
                                {t("underAppeal")}
                            </p>
                        )}

                        <ReadinessCard result={result} onFix={onFix} className={CARD} />
                        <Field className={CARD}>
                            <FieldLabel id="post-tags-label">{t("tags")}</FieldLabel>
                            {/* Focusable (not tabbable), so a missing-tag error can move focus to the group. */}
                            <div
                                id="post-tags"
                                role="group"
                                tabIndex={-1}
                                aria-labelledby="post-tags-label"
                                aria-describedby={errors.tags ? "post-tags-help post-tags-error" : "post-tags-help"}
                                className="flex flex-wrap gap-2 rounded-md outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
                            >
                                {MAJOR_SLUGS.map((slug) => {
                                    const on = tags.includes(slug);
                                    return (
                                        <button
                                            key={slug}
                                            type="button"
                                            aria-pressed={on}
                                            disabled={locked || (!on && tags.length >= MAX_TAGS)}
                                            onClick={() => pickMajor(slug)}
                                            className={cn(MAJOR_CHIP, on ? cn("border-transparent", majorClass(slug)) : "bg-card text-foreground hover:bg-muted")}
                                        >
                                            {on
                                                ? <LuCheck aria-hidden="true" className="size-3.5" />
                                                : <span aria-hidden="true" className={cn("size-2 rounded-full", majorDot(slug))} />}
                                            {majorLabel(slug)}
                                        </button>
                                    );
                                })}
                            </div>
                            {/* Help first, so it does not move when an error appears under it; at the limit it says how to pick another. */}
                            <FieldDescription id="post-tags-help" aria-live="polite">
                                {tags.length >= MAX_TAGS ? t("tagLimit", { max: MAX_TAGS }) : t("tagHelp", { max: MAX_TAGS })}
                            </FieldDescription>
                            {errors.tags && <FieldError id="post-tags-error">{errors.tags}</FieldError>}
                        </Field>

                        <div className={CARD}><CoverPicker value={coverUrl} bodyImages={bodyImages} onChange={setCoverUrl} onUpload={uploadCover} disabled={locked} uploading={coverUploading} /></div>
                        {appealing && (
                            <Field className={CARD}>
                                <FieldLabel htmlFor="post-appeal">{t("appealReason")}</FieldLabel>
                                <Textarea
                                    id="post-appeal"
                                    value={appealReason}
                                    aria-invalid={errors.appeal ? true : undefined}
                                    aria-describedby={errors.appeal ? "post-appeal-help post-appeal-error" : "post-appeal-help"}
                                    onChange={(event) => { setAppealReason(event.target.value); clearError("appeal"); }}
                                    className="h-24 resize-none field-sizing-fixed"
                                />
                                <FieldDescription id="post-appeal-help">{t("appealHint")}</FieldDescription>
                                {errors.appeal && <FieldError id="post-appeal-error">{errors.appeal}</FieldError>}
                            </Field>
                        )}

                    </EditorPanel>
                </div>
            </main>
            <ReadinessBar score={result.score} onOpen={panel.toggle} buttonRef={panel.triggerRef} onHistory={autosave.id ? openHistory : undefined} historyRef={historyBarRef} historyBusy={historyBusy} />
        </form>
    );
}

/**
 * Counts how many times this page was shown again. Under cacheComponents the router keeps a page you left as a hidden
 * React Activity tree: its effects are cleaned up when it hides and run again when it shows, with its state intact.
 * For /blog/new that state is the last post written, so a new visit must start a new form.
 */
function useVisit() {
    const [visit, setVisit] = useState(0);
    const hidden = useRef(false);
    useEffect(() => {
        if (hidden.current) {
            hidden.current = false;
            setVisit((n) => n + 1);
        }
        return () => { hidden.current = true; };
    }, []);
    return visit;
}

// `id` is the post public id when editing; without it the form starts empty.
export default function PostEditor({ id }) {
    const t = useTranslations("blog.editor");
    const mine = useQuery({ ...blogQueries.mine(), retry: retryTransient });
    const post = useQuery({ ...blogQueries.post(id), enabled: !!id, retry: retryTransient });
    // A draft just created on /blog/new opens at once from what is on screen, while the server copy loads.
    const [handoff] = useState(() => (id ? draftHandoff(id) : null));
    const seeded = handoff && { id, status: "draft", draft: { ...handoff, committedVersion: 0 } };
    const visit = useVisit();

    if (mine.isPending || (id && post.isPending && !seeded)) {
        // The page's shape: top bar, toolbar, then the title and a few lines in the writing column.
        return (
            <div className="flex min-h-dvh flex-col [&>*]:![animation:none]" role="status" aria-busy="true" aria-label={t("loading")}>
                <div className="flex h-12 items-center gap-3 border-b px-3 sm:px-4"><Skeleton className="size-8" /><Skeleton className="h-4 w-48" /><Skeleton className="ml-auto h-8 w-24" /></div>
                <div className="flex h-11 items-center border-b"><div className={cn(EDITOR_FRAME, "flex items-center gap-2")}><Skeleton className="h-8 w-28" /><Skeleton className="h-8 w-64" /></div></div>
                <div className={PAGE}>
                <div className={cn(EDITOR_FRAME, "grid items-start gap-6", EDITOR_COLUMNS)}>
                    <div className={SHEET}>
                        <div className="mx-auto flex w-full max-w-[52rem] flex-col gap-4">
                            <Skeleton className="h-9 w-3/4" />
                            <Skeleton className="h-4 w-full" />
                            <Skeleton className="h-4 w-full" />
                            <Skeleton className="h-4 w-2/3" />
                        </div>
                    </div>
                    <Skeleton className="hidden h-64 w-full rounded-xl lg:block" />
                </div>
                </div>
            </div>
        );
    }
    if (id && post.isError) {
        // A missing post has nothing to retry; anything else gets the house retry block.
        if (post.error?.status !== 404) return (
            <div className="mx-auto flex w-full max-w-[40rem] flex-col items-start gap-3 px-4 py-10">
                <ErrorReload data={post.error} refetch={() => post.refetch()} />
                <Button asChild variant="outline">
                    <Link href="/blog/me">{t("backToMine")}</Link>
                </Button>
            </div>
        );
        return (
            <div className="mx-auto flex w-full max-w-[40rem] flex-col items-start gap-3 px-4 py-10">
                <p role="alert" className="text-sm">{t("notExist")}</p>
                <Button asChild variant="outline">
                    <Link href="/blog/me">{t("backToMine")}</Link>
                </Button>
            </div>
        );
    }
    // Keyed by id: another post is another autosave queue. /blog/new also counts its visits, so it always opens empty.
    return <Form key={id ?? `new-${visit}`} post={id ? post.data ?? seeded : null} trusted={mine.data?.trusted ?? false} handedOff={!!handoff} />;
}

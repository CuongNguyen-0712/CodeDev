"use client";

import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { useRouter } from "@/i18n/navigation";
import { useQuery } from "@tanstack/react-query";

import { Badge } from "@/components/shadcn/badge";
import { Button } from "@/components/shadcn/button";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/shadcn/field";
import { Input } from "@/components/shadcn/input";
import { Skeleton } from "@/components/shadcn/skeleton";
import { Textarea } from "@/components/shadcn/textarea";

import CoverPicker from "@/components/blog/coverPicker";
import EditorPanel, { useEditorPanel } from "@/components/blog/editorPanel";
import EditorToolbar from "@/components/blog/editorToolbar";
import EditorTopBar from "@/components/blog/editorTopBar";
import ReadinessCard from "@/components/blog/readinessCard";
import { EDITOR_FRAME, READING_PROSE } from "@/components/blog/shared";
import { cn } from "@/lib/utils";
import { ErrorReload } from "@/components/ui/error";
import { announceRewards } from "@/components/ui/level";
import { useApp } from "@/contexts/appContext";
import { readiness } from "@/lib/blog/readiness.mjs";
import { addTags } from "@/lib/blog/tags.mjs";
import { extractImageUrls } from "@/lib/blog/text.mjs";
import { applyMarkdown } from "@/lib/blog/markdownInsert.mjs";
import { retryTransient } from "@/lib/queryTimes";
import { useCreatePost, useUpdatePost, useUploadBlogImage } from "@/mutations/blog.mutation";
import { blogQueries } from "@/queries/blog.query";

import { LuX } from "react-icons/lu";

// Loaded on the Preview tab only, so the editor's first paint does not include the Markdown stack.
const BlogMarkdown = dynamic(() => import("@/components/blog/markdown"), { loading: () => <Skeleton className="h-40 w-full" /> });

// Inlined at build time by next.config.js, same as portableTextRenderer.
const MEDIA_ORIGINS = (process.env.NEXT_PUBLIC_MEDIA_ORIGINS || "https://res.cloudinary.com").split(",");

const MAX_TAGS = 5;
// The side column is a stack of cards, as in the reference layout.
const CARD = "rounded-xl border bg-card p-4";
const EDITOR_COLUMNS = "lg:grid-cols-[minmax(0,1fr)_22rem] xl:grid-cols-[minmax(0,1fr)_24rem]";
// The writing column is a paper sheet on the muted page, so the doc reads apart from the background.
// Below sm it goes edge to edge with no border: a phone has no width to spend on a frame around it.
const SHEET = "flex min-h-[70vh] w-full min-w-0 flex-col bg-card p-4 max-sm:-mx-3 max-sm:w-auto sm:rounded-xl sm:border sm:p-8 lg:p-10";
const PAGE = "flex-1 bg-card sm:bg-muted/60 sm:py-6 lg:py-8";
const NOTICE = "rounded-xl border border-warning/20 bg-warning-soft p-4 text-sm text-warning";
const placeholder = (n) => `![Uploading… ${n}]()`;   // i18n-ignore: transient Markdown token, replaced when the upload ends
// The server prefixes zod issues with their field path ("tags.0: Invalid tag"); the author only needs the message.
const errorText = (error, fallback) => (error?.message || fallback).replace(/^(title|tags|body|submit|appealReason)(\.\d+)?: /, "");

function Form({ post, trusted }) {
    const t = useTranslations("blog.editor");
    const router = useRouter();
    const { showAlert } = useApp();
    const create = useCreatePost();
    const update = useUpdatePost();
    const upload = useUploadBlogImage();
    const textareaRef = useRef(null);
    const fileRef = useRef(null);
    const uploadCount = useRef(0);

    const [title, setTitle] = useState(post?.title || "");
    const [tags, setTags] = useState(post?.tags || []);
    const [tagInput, setTagInput] = useState("");
    const [tagError, setTagError] = useState("");
    // A textarea hands back LF, so a stored CRLF body is normalised up front; otherwise the first edit would differ from `saved` for good.
    const [body, setBody] = useState(() => (post?.body || "").replace(/\r\n?/g, "\n"));
    const [coverUrl, setCoverUrl] = useState(post?.coverUrl ?? null);
    const [coverUploading, setCoverUploading] = useState(false);
    const noticed = (!!post && ["rejected", "hidden"].includes(post.status)) || (post?.status === "pending" && !!post.appealedAt);
    const panel = useEditorPanel(noticed);
    const [appealReason, setAppealReason] = useState("");
    const [uploading, setUploading] = useState(0);
    const [created, setCreated] = useState(false);
    const [errors, setErrors] = useState({});
    const [tab, setTab] = useState("write");
    // What the server has: the loaded post, then the last save. `dirty` is any difference from it.
    const snapshot = JSON.stringify([title, tags, body, appealReason, coverUrl]);
    // Built from the initial state itself, so the two can never disagree on load.
    const [saved, setSaved] = useState(snapshot);
    const [savedAt, setSavedAt] = useState(null);
    const dirty = snapshot !== saved;
    const clearError = (key) => setErrors((current) => (current[key] ? { ...current, [key]: undefined } : current));

    const appealing = post?.status === "hidden" && !post.appealedAt;
    // A pending post with appealedAt is the appeal under review; the server answers 409 to any save on it.
    const underAppeal = post?.status === "pending" && !!post.appealedAt;
    const locked = (post?.status === "hidden" && !!post.appealedAt) || underAppeal;
    const live = post?.status === "published";
    const pending = create.isPending || update.isPending;
    // A save sent mid-upload would miss the new image or cover.
    const busy = pending || created || uploading > 0 || coverUploading;
    const submitLabel = appealing ? t("sendAppeal") : live ? t("saveChanges") : trusted ? t("publish") : t("submitForReview");
    const submitHint = appealing ? t("hintAppeal")
        : live ? t("hintLive")
            : trusted ? t("hintTrusted")
                : t("hintReview");

    // Every part is a tag; `rest` (the text after the last comma) stays in the input.
    const takeTags = (parts, rest = "") => {
        const result = addTags(tags, parts, MAX_TAGS);
        setTags(result.tags);
        if (result.tags.length) clearError("tags");
        setTagError(result.invalid.length ? t("invalidTag", { tags: result.invalid.join('", "') }) : "");
        setTagInput(rest);
    };

    // Splitting on change (not keydown) also covers paste and IME keyboards that report "Process" or "Unidentified".
    const onTagChange = (event) => {
        const parts = event.target.value.split(",");
        const rest = parts.pop();
        if (parts.length) takeTags(parts, rest);
        else setTagInput(rest);
    };

    const onTagKeyDown = (event) => {
        if (event.key === "Enter") {
            event.preventDefault();
            takeTags([tagInput]);
        } else if (event.key === "Backspace" && !tagInput) {
            setTags(tags.slice(0, -1));
        }
    };

    const uploadImage = async (file) => {
        const area = textareaRef.current;
        const at = area ? area.selectionStart : body.length;
        const token = placeholder(++uploadCount.current);
        setBody((current) => current.slice(0, at) + token + current.slice(at));
        setUploading((n) => n + 1);
        try {
            const { url } = await upload.mutateAsync(file);
            setBody((current) => current.replace(token, `![image](${url})`));
        } catch (error) {
            setBody((current) => current.replace(token, ""));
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

    // The browser prompt on tab close or reload, only while there is something to lose.
    useEffect(() => {
        if (!dirty) return;
        const warn = (event) => { event.preventDefault(); event.returnValue = ""; };
        window.addEventListener("beforeunload", warn);
        return () => window.removeEventListener("beforeunload", warn);
    }, [dirty]);

    // A Markdown button: rewrite the body, then give the writer back the caret or the placeholder to type over.
    const format = (action) => {
        const area = textareaRef.current;
        if (!area || locked) return;
        const next = applyMarkdown(action, body, area.selectionStart, area.selectionEnd);
        setBody(next.text);
        requestAnimationFrame(() => {
            area.focus();
            area.setSelectionRange(next.start, next.end);
        });
    };

    const onKeyDown = (event) => {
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

    const save = (submit) => {
        // Missing fields are reported on the field, and the first one takes focus; toasts are for server errors.
        const missing = {
            ...(!title.trim() && { title: t("addTitle") }),
            ...(!tags.length && { tags: t("addTag") }),
            ...(appealing && !appealReason.trim() && { appeal: t("explainAppeal") }),
        };
        setErrors(missing);
        const first = missing.title ? "post-title" : missing.tags ? "post-tags" : missing.appeal ? "post-appeal" : null;
        if (first) {
            // Tags and appeal live in the panel, which may be closed.
            // The title field is only on the Write tab; from Preview it mounts first.
            if (first === "post-title" && tab === "write") return document.getElementById(first)?.focus();
            if (first === "post-title") {
                setTab("write");
                return requestAnimationFrame(() => document.getElementById(first)?.focus());
            }
            panel.show();
            return requestAnimationFrame(() => document.getElementById(first)?.focus());
        }

        const input = {
            title: title.trim(),
            tags,
            body,
            // Always sent: an update without it clears the cover.
            coverUrl,
            submit,
            ...(appealing ? { appealReason: appealReason.trim() } : {}),
        };
        const sent = snapshot;
        const onSaved = () => { setSaved(sent); setSavedAt(new Date()); };
        const onError = (error) => showAlert(error?.status || 500, errorText(error, t("notSaved")));
        // The publish toast replaces the plain alert when the server paid EXP.
        const announce = (result, alert) => result?.rewards
            ? announceRewards(result.rewards, { title: t("published"), id: `blog-published:${result.id}` })
            : showAlert(200, alert);

        if (post) {
            update.mutate({ id: post.id, ...input }, {
                onSuccess: (result) => {
                    onSaved();
                    announce(result, appealing ? t("appealSent") : live ? t("changesSaved") : submit ? t("submitted") : t("draftSaved"));
                    if (submit) router.push("/blog/me");
                },
                onError,
            });
        } else {
            create.mutate(input, {
                onSuccess: (result) => {
                    onSaved();
                    setCreated(true);
                    announce(result, submit ? t("submitted") : t("draftSaved"));
                    router.replace(submit ? "/blog/me" : `/blog/edit/${result.id}`);
                },
                onError,
            });
        }
    };

    const wordCount = body.split(/\s+/).filter(Boolean).length;

    return (
        <form className="flex min-h-dvh w-full min-w-0 flex-col bg-background" onSubmit={(event) => event.preventDefault()} aria-busy={pending}>
            <EditorTopBar
                title={title}
                status={post?.status || "draft"}
                savedAt={savedAt}
                primaryLabel={submitLabel}
                onPrimary={locked ? undefined : () => save(!live)}
                onSaveDraft={locked || appealing || live ? undefined : () => save(false)}
                busy={busy}
                pending={pending}
                dirty={dirty}
            />
            <EditorToolbar
                onAction={format}
                onImage={() => fileRef.current?.click()}
                tab={tab}
                onTabChange={setTab}
                disabled={locked}
                uploading={uploading > 0}
                score={result.score}
                panelOpen={panel.open}
                onTogglePanel={panel.toggle}
                checkRef={panel.triggerRef}
            />
            <input ref={fileRef} type="file" accept="image/*" className="sr-only" tabIndex={-1} aria-hidden="true" onChange={onFile} />

            <main className={PAGE}>
                <h1 className="sr-only">{post ? t("editTitle") : t("newPost")}</h1>
                {/* Same container as the toolbar, so its controls and the doc column share a left edge. */}
                <div className={cn(EDITOR_FRAME, "grid items-start gap-6", panel.desktop && panel.open && EDITOR_COLUMNS)}>
                    <div className={SHEET}>
                        {/* The sheet fills its column; the text inside keeps a readable measure. */}
                        <div className="mx-auto flex w-full max-w-[52rem] min-w-0 flex-1 flex-col gap-5 break-words">
                            {tab === "write" ? (
                                <Field>
                                    <FieldLabel htmlFor="post-title" className="sr-only">{t("title")}</FieldLabel>
                                    <Textarea
                                        id="post-title"
                                        rows={1}
                                        className="min-h-0 resize-none rounded-none border-0 bg-transparent px-0 py-0 text-2xl leading-tight font-bold tracking-tight shadow-none md:text-3xl focus-visible:ring-0 dark:bg-transparent"
                                        value={title}
                                        maxLength={150}
                                        placeholder={t("titlePlaceholder")}
                                        disabled={locked}
                                        aria-invalid={errors.title ? true : undefined}
                                        aria-describedby={errors.title ? "post-title-help post-title-error" : "post-title-help"}
                                        onChange={(event) => { setTitle(event.target.value.replace(/\n/g, " ")); clearError("title"); }}
                                        onKeyDown={(event) => {
                                            if (event.key !== "Enter") return;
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
                                    onChange={(event) => setBody(event.target.value)}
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
                            <FieldLabel htmlFor="post-tags">{t("tags")}</FieldLabel>
                            <div className="flex flex-wrap items-center gap-2">
                                {tags.map((tag) => (
                                    <Badge key={tag} variant="primary" className="gap-1">
                                        {tag}
                                        <button
                                            type="button"
                                            aria-label={t("removeTag", { tag })}
                                            // A 20px target with its own focus ring: the Badge ring does not reach an inner button.
                                            // The ring is inset, because the Badge clips anything drawn outside it.
                                            className="-mr-1 inline-flex size-5 cursor-pointer items-center justify-center rounded-sm hover:bg-primary/15 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset disabled:pointer-events-none disabled:opacity-50"
                                            disabled={locked}
                                            onClick={() => setTags(tags.filter((item) => item !== tag))}
                                        >
                                            <LuX className="size-3" aria-hidden="true" />
                                        </button>
                                    </Badge>
                                ))}
                                <Input
                                    id="post-tags"
                                    className="w-40 flex-1 bg-card dark:bg-card"
                                    value={tagInput}
                                    placeholder={t("addTagPlaceholder")}
                                    disabled={locked || tags.length >= MAX_TAGS}
                                    aria-invalid={tagError || errors.tags ? true : undefined}
                                    aria-describedby={tagError || errors.tags ? "post-tags-help post-tags-error" : "post-tags-help"}
                                    onChange={onTagChange}
                                    onKeyDown={onTagKeyDown}
                                    onBlur={() => tagInput.trim() && takeTags([tagInput])}
                                />
                            </div>
                            {/* Help first, so it does not move when an error appears under it. */}
                            <FieldDescription id="post-tags-help">{t("tagHelp", { max: MAX_TAGS })}</FieldDescription>
                            {(tagError || errors.tags) && <FieldError id="post-tags-error">{tagError || errors.tags}</FieldError>}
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
        </form>
    );
}

// `id` is the post public id when editing; without it the form starts empty.
export default function PostEditor({ id }) {
    const t = useTranslations("blog.editor");
    const mine = useQuery({ ...blogQueries.mine(), retry: retryTransient });
    const post = useQuery({ ...blogQueries.post(id), enabled: !!id, retry: retryTransient });

    if (mine.isPending || (id && post.isPending)) {
        // The page's shape: top bar, toolbar, then the title and a few lines in the writing column.
        return (
            <div className="flex min-h-dvh flex-col [&>*]:![animation:none]" role="status" aria-busy="true" aria-label={t("loading")}>
                <div className="flex h-12 items-center gap-3 border-b px-3"><Skeleton className="size-8" /><Skeleton className="h-4 w-48" /><Skeleton className="ml-auto h-8 w-24" /></div>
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
    return <Form post={id ? post.data : null} trusted={mine.data?.trusted ?? false} />;
}

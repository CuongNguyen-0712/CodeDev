"use client";

import { useRef, useState } from "react";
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
import { Spinner } from "@/components/shadcn/spinner";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/shadcn/tabs";
import { Textarea } from "@/components/shadcn/textarea";

import { READING_PROSE } from "@/components/blog/shared";
import { ErrorReload } from "@/components/ui/error";
import { announceRewards } from "@/components/ui/level";
import { useApp } from "@/contexts/appContext";
import { addTags } from "@/lib/blog/tags.mjs";
import { applyMarkdown } from "@/lib/blog/markdownInsert.mjs";
import { retryTransient } from "@/lib/queryTimes";
import { useCreatePost, useUpdatePost, useUploadBlogImage } from "@/mutations/blog.mutation";
import { blogQueries } from "@/queries/blog.query";

import { LuImagePlus, LuX } from "react-icons/lu";

// Loaded on the Preview tab only, so the editor's first paint does not include the Markdown stack.
const BlogMarkdown = dynamic(() => import("@/components/blog/markdown"), { loading: () => <Skeleton className="h-40 w-full" /> });

// Inlined at build time by next.config.js, same as portableTextRenderer.
const MEDIA_ORIGINS = (process.env.NEXT_PUBLIC_MEDIA_ORIGINS || "https://res.cloudinary.com").split(",");

const MAX_TAGS = 5;
const placeholder = (n) => `![Uploading… ${n}]()`;   // i18n-ignore: transient Markdown token, replaced when the upload ends
// The server prefixes zod issues with their field path ("tags.0: Invalid tag"); the author only needs the message.
const errorText = (error, fallback) => (error?.message || fallback).replace(/^(title|tags|body|submit|appealReason)(\.\d+)?: /, "");

// The help line under the body: one chip per piece of syntax.
// The composer's Markdown buttons (lib/blog/markdownInsert.mjs): what the chip shows (syntax, not translated) and the key of its name.
const MARKDOWN_BUTTONS = [
    { action: "h2", label: "H2" },   // i18n-ignore: Markdown syntax
    { action: "h3", label: "H3" },   // i18n-ignore: Markdown syntax
    { action: "h4", label: "H4" },   // i18n-ignore: Markdown syntax
    { action: "bold", label: "**bold**" },   // i18n-ignore: Markdown syntax
    { action: "code", label: "`code`" },   // i18n-ignore: Markdown syntax
    { action: "codeblock", label: "```js app.js" },   // i18n-ignore: Markdown syntax
    { action: "list", label: "- list" },   // i18n-ignore: Markdown syntax
    { action: "link", label: "[text](url)" },   // i18n-ignore: Markdown syntax
];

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
    const [body, setBody] = useState(post?.body || "");
    const [appealReason, setAppealReason] = useState("");
    const [uploading, setUploading] = useState(0);
    const [created, setCreated] = useState(false);
    const [errors, setErrors] = useState({});
    const [tab, setTab] = useState("write");
    const clearError = (key) => setErrors((current) => (current[key] ? { ...current, [key]: undefined } : current));

    const appealing = post?.status === "hidden" && !post.appealedAt;
    // A pending post with appealedAt is the appeal under review; the server answers 409 to any save on it.
    const underAppeal = post?.status === "pending" && !!post.appealedAt;
    const locked = (post?.status === "hidden" && !!post.appealedAt) || underAppeal;
    const live = post?.status === "published";
    const pending = create.isPending || update.isPending;
    const busy = pending || created || uploading > 0;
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
        if (first) return document.getElementById(first)?.focus();

        const input = {
            title: title.trim(),
            tags,
            body,
            submit,
            ...(appealing ? { appealReason: appealReason.trim() } : {}),
        };
        const onError = (error) => showAlert(error?.status || 500, errorText(error, t("notSaved")));
        // The publish toast replaces the plain alert when the server paid EXP.
        const announce = (saved, alert) => saved?.rewards
            ? announceRewards(saved.rewards, { title: t("published"), id: `blog-published:${saved.id}` })
            : showAlert(200, alert);

        if (post) {
            update.mutate({ id: post.id, ...input }, {
                onSuccess: (saved) => {
                    announce(saved, appealing ? t("appealSent") : live ? t("changesSaved") : submit ? t("submitted") : t("draftSaved"));
                    if (submit) router.push("/blog/me");
                },
                onError,
            });
        } else {
            create.mutate(input, {
                onSuccess: (saved) => {
                    setCreated(true);
                    announce(saved, submit ? t("submitted") : t("draftSaved"));
                    router.replace(submit ? "/blog/me" : `/blog/edit/${saved.id}`);
                },
                onError,
            });
        }
    };

    const wordCount = body.split(/\s+/).filter(Boolean).length;

    return (
        <form
            className="flex flex-col gap-5"
            onSubmit={(event) => event.preventDefault()}
            aria-busy={pending}
        >
            {post?.status === "rejected" && post.rejectReason && (
                <p role="status" className="rounded-lg border border-warning/20 bg-warning-soft p-3 text-sm text-warning">
                    {t("rejected", { reason: post.rejectReason })}
                </p>
            )}
            {post?.status === "hidden" && (
                <p role="status" className="rounded-lg border border-warning/20 bg-warning-soft p-3 text-sm text-warning">
                    {t("hidden", { hasReason: post.hiddenReason ? "yes" : "no", reason: post.hiddenReason ?? "", used: locked ? "yes" : "no" })}
                </p>
            )}
            {underAppeal && (
                <p role="status" className="rounded-lg border border-warning/20 bg-warning-soft p-3 text-sm text-warning">
                    {t("underAppeal")}
                </p>
            )}

            <Field>
                <FieldLabel htmlFor="post-title">{t("title")}</FieldLabel>
                <Input
                    id="post-title"
                    className="h-10 bg-card text-base font-medium dark:bg-card"
                    value={title}
                    maxLength={150}
                    placeholder={t("titlePlaceholder")}
                    disabled={locked}
                    aria-invalid={errors.title ? true : undefined}
                    aria-describedby={errors.title ? "post-title-help post-title-error" : "post-title-help"}
                    onChange={(event) => { setTitle(event.target.value); clearError("title"); }}
                />
                {/* Help first, so it does not move when an error appears under it. */}
                <FieldDescription id="post-title-help" className="tabular-nums">{title.length}/150</FieldDescription>
                {errors.title && <FieldError id="post-title-error">{errors.title}</FieldError>}
            </Field>

            <Field>
                <FieldLabel htmlFor="post-tags">{t("tags")}</FieldLabel>
                <div className="flex flex-wrap items-center gap-2">
                    {tags.map((tag) => (
                        <Badge key={tag} variant="primary" className="gap-1">
                            {tag}
                            <button
                                type="button"
                                aria-label={t("removeTag", { tag })}
                                // A 20px target with its own focus ring: the Badge's ring does not reach an inner button.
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

            {/* One framed composer: toolbar, text and help share a card-coloured box, so the text area is
                not a grey block on the page and the focus ring wraps the whole thing. */}
            <Tabs value={tab} onValueChange={setTab} className="gap-0 overflow-hidden rounded-lg border bg-card focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/30 focus-within:ring-inset">
                <div className="flex min-h-11 flex-wrap items-center justify-between gap-2 border-b bg-muted/40 px-2 py-1.5">
                    <TabsList>
                        <TabsTrigger value="write">{t("write")}</TabsTrigger>
                        <TabsTrigger value="preview">{t("preview")}</TabsTrigger>
                    </TabsList>
                    {/* Only on Write: on Preview it would insert into a textarea nobody sees. */}
                    {tab === "write" && (
                        <Button type="button" variant="ghost" size="sm" disabled={locked} onClick={() => fileRef.current?.click()}>
                            {uploading > 0 ? <Spinner /> : <LuImagePlus aria-hidden="true" />}
                            {t("addImage")}
                        </Button>
                    )}
                    <input ref={fileRef} type="file" accept="image/*" className="sr-only" tabIndex={-1} aria-hidden="true" onChange={onFile} />
                </div>
                <TabsContent value="write">
                    <Textarea
                        ref={textareaRef}
                        aria-label={t("bodyLabel")}
                        aria-describedby="post-body-help"
                        // Fixed height (the base grows with the text): the page and its action bar stay put while writing.
                        // Borderless on the card colour: the composer box draws the frame and the focus ring.
                        className="h-[min(28rem,55dvh)] min-h-64 resize-none overflow-y-auto rounded-none border-0 bg-transparent px-4 py-3 font-mono leading-relaxed shadow-none field-sizing-fixed focus-visible:ring-0 dark:bg-transparent"
                        value={body}
                        placeholder={t("bodyPlaceholder")}
                        disabled={locked}
                        onChange={(event) => setBody(event.target.value)}
                        onPaste={onPaste}
                    />
                </TabsContent>
                <TabsContent value="preview">
                    <div className="h-[min(28rem,55dvh)] min-h-64 overflow-y-auto px-5 py-4">
                        {/* Same size and column as the post page, so the preview is what readers get. */}
                        <div className="max-w-[40rem]">
                            {body.trim() ? <BlogMarkdown body={body} origins={MEDIA_ORIGINS} className={READING_PROSE} /> : <p className="text-sm text-muted-foreground">{t("nothingToPreview")}</p>}
                        </div>
                    </div>
                </TabsContent>
                <div id="post-body-help" className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
                    {/* The hints are buttons: each inserts its syntax at the caret, or wraps the selected text. */}
                    <span role="toolbar" aria-label={t("markdown")} className="flex flex-wrap items-center gap-1.5">
                        <span className="mr-0.5" aria-hidden="true">{t("markdown")}</span>
                        {MARKDOWN_BUTTONS.map(({ action, label }) => (
                            <button
                                key={action}
                                type="button"
                                aria-label={t(`md.${action}`)}
                                title={t(`md.${action}`)}
                                disabled={locked || tab !== "write"}
                                onClick={() => format(action)}
                                className="cursor-pointer rounded border bg-background px-1.5 py-0.5 font-mono text-[0.6875rem] leading-none text-foreground transition-colors hover:border-primary/40 hover:bg-primary-soft focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:pointer-events-none disabled:opacity-50"
                            >
                                {label}
                            </button>
                        ))}
                    </span>
                    <span className="tabular-nums">{t("stats", { words: wordCount, minutes: Math.max(1, Math.ceil(wordCount / 200)) })}</span>
                </div>
            </Tabs>

            {appealing && (
                <Field>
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

            {locked ? (
                <div>
                    <Button asChild variant="outline">
                        <Link href="/blog/me">{t("backToMine")}</Link>
                    </Button>
                </div>
            ) : (
                // Sticks to the bottom, so the primary action stays in reach on a long post.
                <div className="sticky bottom-0 z-10 flex flex-wrap items-center gap-x-2 gap-y-2 border-t bg-background/95 py-3 backdrop-blur-sm">
                    {/* A live post stays published on save (lib/blog/status.mjs), so it has one "Save changes" button. */}
                    {/* Phones: 12px padding keeps the three actions on one 343px row. */}
                    <Button type="button" disabled={busy} onClick={() => save(!live)} className="max-sm:px-3">
                        {pending && <Spinner />}
                        {submitLabel}
                    </Button>
                    {!appealing && !live && (
                        <Button type="button" variant="outline" disabled={busy} onClick={() => save(false)} className="max-sm:px-3">
                            {t("saveDraft")}
                        </Button>
                    )}
                    <p className="order-last basis-full text-xs text-muted-foreground sm:order-none sm:basis-auto sm:pl-2">{submitHint}</p>
                    <Button asChild variant="ghost" className="ml-auto max-sm:px-3">
                        <Link href="/blog/me">{t("cancel")}</Link>
                    </Button>
                </div>
            )}
        </form>
    );
}

// `id` is the post public id when editing; without it the form starts empty.
export default function PostEditor({ id }) {
    const t = useTranslations("blog.editor");
    const mine = useQuery({ ...blogQueries.mine(), retry: retryTransient });
    const post = useQuery({ ...blogQueries.post(id), enabled: !!id, retry: retryTransient });

    if (mine.isPending || (id && post.isPending)) {
        // The form's shape: Title, Tags (with its help line), Write/Preview with Add image, the body, the actions.
        return (
            <div className="flex flex-col gap-5" aria-busy="true" aria-label={t("loading")}>
                <div className="flex flex-col gap-3">
                    <Skeleton className="h-4 w-10" />
                    <Skeleton className="h-10 w-full" />
                </div>
                <div className="flex flex-col gap-3">
                    <Skeleton className="h-4 w-10" />
                    <Skeleton className="h-9 w-full" />
                    <Skeleton className="h-3.5 w-56" />
                </div>
                <div className="flex flex-col gap-2">
                    <div className="flex items-center justify-between">
                        <Skeleton className="h-9 w-36" />
                        <Skeleton className="h-8 w-28" />
                    </div>
                    <Skeleton className="h-80 w-full" />
                </div>
                <div className="flex gap-2 border-t py-3">
                    <Skeleton className="h-9 w-24" />
                    <Skeleton className="h-9 w-28" />
                </div>
            </div>
        );
    }
    if (id && post.isError) {
        // A missing post has nothing to retry; anything else gets the house retry block.
        if (post.error?.status !== 404) return <ErrorReload data={post.error} refetch={() => post.refetch()} />;
        return (
            <div className="flex flex-col items-start gap-3">
                <p role="alert" className="text-sm">{t("notExist")}</p>
                <Button asChild variant="outline">
                    <Link href="/blog/me">{t("backToMine")}</Link>
                </Button>
            </div>
        );
    }
    return <Form post={id ? post.data : null} trusted={mine.data?.trusted ?? false} />;
}

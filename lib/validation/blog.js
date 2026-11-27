import { z } from "zod";

import { MAJOR_SLUGS } from "@/lib/blog/majors.mjs";
import { BLOG_LIMITS, normalizeTags } from "@/lib/blog/text.mjs";
import { adminReason } from "@/lib/validation/reason";

const tag = z.enum(MAJOR_SLUGS, { error: "Invalid tag" });
const reason = z.string().trim().min(5, "Give a reason of at least 5 characters").max(BLOG_LIMITS.appealReason);
const cursor = z.string().trim().max(200).optional();

export const postInputSchema = z.object({
    title: z.string().trim().min(3, "Title is too short").max(BLOG_LIMITS.title),
    tags: z.array(z.string()).max(BLOG_LIMITS.tags).transform(normalizeTags).pipe(z.array(tag).min(1, "Add at least one tag").max(BLOG_LIMITS.tags)),
    body: z.string().trim().min(1, "Write something").max(BLOG_LIMITS.body),
    coverUrl: z.string().url().max(500).nullable().default(null),
    submit: z.boolean().default(false),
});

// Autosave accepts partial content: title/body may be empty, tags may be empty.
export const draftInputSchema = z.object({
    title: z.string().trim().max(BLOG_LIMITS.title),
    tags: z.array(z.string()).max(BLOG_LIMITS.tags).transform(normalizeTags).pipe(z.array(tag).max(BLOG_LIMITS.tags)),
    body: z.string().max(BLOG_LIMITS.body),
    coverUrl: z.string().url().max(500).nullable().default(null),
});

export const commitInputSchema = z.object({
    submit: z.boolean(),
    appealReason: z.string().trim().min(10).max(BLOG_LIMITS.appealReason).optional(),
    scheduleAt: z.iso.datetime({ offset: true }).optional(),
});

export const commentInputSchema = z.object({ body: z.string().trim().min(1, "Write a comment").max(2000) });

const reportReason = (message) => z.string().trim().min(5, message).max(500);
export const reportSchema = z.object({ reason: reportReason("Give a reason of at least 5 characters") });
// The same rule for the chat report form, whose message is a dictionary key shown through translateIssue (the API keeps the English one above).
export const reportFormSchema = z.object({ reason: reportReason("validation.reportReasonMin") });   // i18n-ignore: validation key

export const postListSchema = z.object({
    tag: tag.optional(),
    sort: z.enum(["new", "top"]).default("new"),
    q: z.string().trim().min(2).max(100).optional(),
    cursor,
});

export const adminBlogListSchema = z.object({
    status: z.enum(["pending", "appeal", "hidden", "rejected", "published", "reported"]),
    q: z.string().trim().max(100).optional(),
    cursor,
});

export const adminBlogActionSchema = z.object({
    action: z.enum(["approve", "reject", "hide", "show", "dismiss"]),
    reason: adminReason.optional(),
}).refine((v) => !["reject", "hide", "dismiss"].includes(v.action) || v.reason, { message: "Give a reason of at least 10 characters", path: ["reason"] });   // i18n-ignore: API error text, stays English

// One shared decision for up to 50 posts (ids as in /api/admin/blog/[id]).
export const adminBlogBulkSchema = z.object({
    ids: z.array(z.string().regex(/^pst_[0-9a-z]{26}$/, "Invalid post id")).min(1).max(50).transform((list) => [...new Set(list)]),
    action: z.enum(["approve", "reject", "hide", "show", "dismiss"]),
    reason: adminReason.optional(),
}).refine((v) => !["reject", "hide", "dismiss"].includes(v.action) || v.reason, { message: "Give a reason of at least 10 characters", path: ["reason"] });   // i18n-ignore: API error text, stays English

import { z } from "zod";

import { ApiError } from "@/lib/error/apiError";
import { adminReason } from "@/lib/validation/reason";

export { adminReason };

/**
 * Request schemas for onboarding, commerce and admin APIs. Everything a client sends is parsed
 * here; prices, user ids of the caller and statuses the server decides are never accepted.
 */

export const ONBOARDING_STEPS = ["role", "industry", "level_goals", "review", "recommendations"];
export const EXPERIENCE_LEVELS = ["beginner", "junior", "intermediate", "advanced"];
export const PUBLISH_STATUSES = ["draft", "published", "unpublished", "archived"];
export const ACCESS_MODELS = ["free", "premium"];
export const COURSE_TYPES = ["course", "project", "workshop"];
export const COURSE_LEVELS = ["beginner", "intermediate", "advanced", "expert", "master"];

const code = z.string().trim().regex(/^[a-z0-9_]{1,50}$/, "Invalid code");
const codeList = (max) => z.array(code).max(max).transform((list) => [...new Set(list)]);
export const publicId = z.string().trim().regex(/^[A-Za-z0-9_-]{1,64}$/, "Invalid id");
export const idempotencyKey = z.string().trim().regex(/^[A-Za-z0-9_-]{8,100}$/, "Invalid request key");

export const onboardingStepSchema = z.object({
    step: z.enum(["role", "industry", "level_goals", "review"]),
    roleCode: code.optional(),
    industryCodes: codeList(12).optional(),
    experienceLevel: z.enum(EXPERIENCE_LEVELS).optional(),
    goalCodes: codeList(10).optional(),
    preferredLanguageId: z.number().int().positive().max(2_147_483_647).nullable().optional(),
}).strict().superRefine((value, ctx) => {
    if (value.step === "role" && !value.roleCode) {
        ctx.addIssue({ code: "custom", path: ["roleCode"], message: "Choose a role" }); // i18n-ignore: API error message
    }
    if (value.step === "level_goals") {
        if (!value.experienceLevel) ctx.addIssue({ code: "custom", path: ["experienceLevel"], message: "Choose your experience level" }); // i18n-ignore: API error message
        if (!value.goalCodes?.length) ctx.addIssue({ code: "custom", path: ["goalCodes"], message: "Choose at least one goal" }); // i18n-ignore: API error message
    }
});

export const preferencesPatchSchema = z.object({
    roleCode: code.nullable().optional(),
    industryCodes: codeList(12).optional(),
    experienceLevel: z.enum(EXPERIENCE_LEVELS).nullable().optional(),
    goalCodes: codeList(10).optional(),
    preferredLanguageId: z.number().int().positive().max(2_147_483_647).nullable().optional(),
}).strict();

export const purchaseSchema = z.object({
    courseId: publicId,
    idempotencyKey,
    method: z.enum(["vietqr", "card"]).optional(),
}).strict();

export const adminCoursePatchSchema = z.object({
    accessModel: z.enum(ACCESS_MODELS).optional(),
    courseType: z.enum(COURSE_TYPES).optional(),
    level: z.enum(COURSE_LEVELS).optional(),
    skills: z.array(z.object({ code, weight: z.number().int().min(1).max(5) }).strict()).max(30).optional(),
    roleCodes: codeList(20).optional(),
    industryCodes: codeList(20).optional(),
    goalCodes: codeList(20).optional(),
    prerequisiteIds: z.array(publicId).max(10).transform((list) => [...new Set(list)]).optional(),
    reason: adminReason.optional(),
}).strict();

export const adminPublishSchema = z.object({
    status: z.enum(PUBLISH_STATUSES),
    reason: adminReason,
}).strict();

export const adminOfferSchema = z.object({
    priceType: z.enum(["money", "points"]),
    amount: z.number().int().positive().max(1_000_000_000),
    currency: z.string().trim().regex(/^[A-Z]{3}$/).optional(),
    reason: adminReason,
}).strict().superRefine((value, ctx) => {
    if (value.priceType === "money" && !value.currency) {
        ctx.addIssue({ code: "custom", path: ["currency"], message: "Currency is required for a money price" }); // i18n-ignore: API error message
    }
    if (value.priceType === "points" && value.currency) {
        ctx.addIssue({ code: "custom", path: ["currency"], message: "A points price has no currency" }); // i18n-ignore: API error message
    }
});

export const adminOfferDeleteSchema = z.object({
    priceType: z.enum(["money", "points"]),
    reason: adminReason,
}).strict();

export const adminPointsAdjustSchema = z.object({
    userId: publicId,
    amount: z.number().int().refine((n) => n !== 0, "Amount cannot be 0").refine((n) => Math.abs(n) <= 1_000_000, "Amount is too large"),
    reason: adminReason,
    idempotencyKey,
}).strict();

export const adminRefundSchema = z.object({
    reason: adminReason,
    transferReference: z.string().trim().min(3).max(100).optional(),
}).strict();

export const adminGrantSchema = z.object({
    userId: publicId,
    courseId: publicId,
    expiresAt: z.iso.datetime({ offset: true }).optional(),
    reason: adminReason,
}).strict();

export const adminRevokeSchema = z.object({
    entitlementId: publicId,
    reason: adminReason,
}).strict();

/** Parses `data` or throws ApiError 400 with the first issue (field: message). */
export function parseOrThrow(schema, data) {
    const result = schema.safeParse(data);
    if (!result.success) {
        const issue = result.error.issues[0];
        const field = issue?.path?.length ? `${issue.path.join(".")}: ` : "";
        throw new ApiError(`${field}${issue?.message || "Invalid request"}`, 400, { code: "INVALID_REQUEST" });
    }
    return result.data;
}

/**
 * Reads the raw body as text, streaming and counting bytes: throws ApiError 413 as soon as more
 * than `maxBytes` arrive (the rest is never buffered). The text is the exact decoded body, safe
 * for signature checks.
 */
export async function readBodyText(req, maxBytes) {
    const tooLarge = () => new ApiError("Request body is too large", 413);
    if (Number(req.headers.get("content-length")) > maxBytes) throw tooLarge();
    if (!req.body) return "";
    const reader = req.body.getReader();
    const chunks = [];
    let size = 0;
    for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > maxBytes) {
            await reader.cancel().catch(() => {});
            throw tooLarge();
        }
        chunks.push(value);
    }
    return new TextDecoder().decode(Buffer.concat(chunks));
}

/** Reads a JSON body (max 16 KB by default) or throws ApiError 413 / 400. */
export async function readJson(req, maxBytes = 16 * 1024) {
    const text = await readBodyText(req, maxBytes);
    if (!text) return {};
    try {
        return JSON.parse(text);
    } catch {
        throw new ApiError("Invalid JSON body", 400, { code: "INVALID_REQUEST" });
    }
}

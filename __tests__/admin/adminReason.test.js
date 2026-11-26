// Every admin action that changes money, points, access or public content needs a reason of at
// least 10 characters, checked by the server (docs/superpowers/specs/2026-11-26-admin-functional-gaps-design.md 4.1).
import { describe, expect, it } from "vitest";

import { adminAnnouncementActionSchema, adminCatalogDeleteSchema,adminChatReportActionSchema, adminStructureChangeSchema } from "@/lib/validation/admin";
import { adminBlogActionSchema } from "@/lib/validation/blog";
import {
    adminCoursePatchSchema, adminGrantSchema, adminOfferDeleteSchema, adminOfferSchema, adminPointsAdjustSchema,
    adminPublishSchema, adminReason, adminRefundSchema, adminRevokeSchema,
} from "@/lib/validation/premium";

const ok = "duplicate of an earlier post";
const short = "too short";   // 9 characters
const valid = (schema, value) => schema.safeParse(value).success;

describe("adminReason", () => {
    it("rejects blank, padded-short and over-long reasons", () => {
        expect(valid(adminReason, "          ")).toBe(false);
        expect(valid(adminReason, `  ${short}  `)).toBe(false);
        expect(valid(adminReason, "x".repeat(501))).toBe(false);
        expect(valid(adminReason, ok)).toBe(true);
    });

    it("is required on publish, prices, points, grants, refunds, catalog and structure", () => {
        expect(valid(adminPublishSchema, { status: "published" })).toBe(false);
        expect(valid(adminPublishSchema, { status: "published", reason: ok })).toBe(true);
        expect(valid(adminOfferSchema, { priceType: "points", amount: 100 })).toBe(false);
        expect(valid(adminOfferSchema, { priceType: "points", amount: 100, reason: ok })).toBe(true);
        expect(valid(adminOfferDeleteSchema, { priceType: "points", reason: short })).toBe(false);
        expect(valid(adminPointsAdjustSchema, { userId: "u1", amount: 5, reason: short, idempotencyKey: "key-12345" })).toBe(false);
        expect(valid(adminPointsAdjustSchema, { userId: "u1", amount: 5, reason: ok, idempotencyKey: "key-12345" })).toBe(true);
        expect(valid(adminGrantSchema, { userId: "u1", courseId: "c1", reason: short })).toBe(false);
        expect(valid(adminRevokeSchema, { entitlementId: "e1", reason: short })).toBe(false);
        expect(valid(adminRefundSchema, { reason: short })).toBe(false);
        expect(valid(adminCatalogDeleteSchema, { reason: short })).toBe(false);
        expect(valid(adminStructureChangeSchema, { kind: "module", itemId: "1", hidden: true, reason: short })).toBe(false);
    });

    it("explains a missing reason in words, not zod's type error", () => {
        const result = adminPublishSchema.safeParse({ status: "published" });
        expect(result.error.issues[0].message).toBe("Give a reason of at least 10 characters");
    });

    it("keeps course metadata saves reason-optional", () => {
        expect(valid(adminCoursePatchSchema, { level: "advanced" })).toBe(true);
        expect(valid(adminCoursePatchSchema, { level: "advanced", reason: short })).toBe(false);
    });

    it("needs a reason to dismiss a chat or blog report, not to approve a post", () => {
        expect(valid(adminChatReportActionSchema, { action: "dismiss" })).toBe(false);
        expect(valid(adminChatReportActionSchema, { action: "dismiss", reason: ok })).toBe(true);
        expect(valid(adminBlogActionSchema, { action: "dismiss" })).toBe(false);
        expect(valid(adminBlogActionSchema, { action: "reject", reason: short })).toBe(false);
        expect(valid(adminBlogActionSchema, { action: "reject", reason: ok })).toBe(true);
        expect(valid(adminBlogActionSchema, { action: "approve" })).toBe(true);
    });

    it("needs a reason to cancel or retract an announcement, not to retry one", () => {
        expect(valid(adminAnnouncementActionSchema, { action: "cancel" })).toBe(false);
        expect(valid(adminAnnouncementActionSchema, { action: "retract" })).toBe(false);
        expect(valid(adminAnnouncementActionSchema, { action: "retract", reason: short })).toBe(false);
        expect(valid(adminAnnouncementActionSchema, { action: "cancel", reason: ok })).toBe(true);
        expect(valid(adminAnnouncementActionSchema, { action: "retry" })).toBe(true);
    });
});

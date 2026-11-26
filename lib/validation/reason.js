import { z } from "zod";

/**
 * Why an admin changed money, points, access or public content: stored in identity.audit_log.reason.
 * Zod only, because lib/validation/blog.js (imported by client components) uses it too.
 */
export const adminReason = z.string().trim().min(10, "Give a reason of at least 10 characters").max(500);

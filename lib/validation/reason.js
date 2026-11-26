import { z } from "zod";

/**
 * Why an admin changed money, points, access or public content: stored in identity.audit_log.reason.
 * Zod only, because lib/validation/blog.js (imported by client components) uses it too.
 */
const MESSAGE = "Give a reason of at least 10 characters";
// The same words whether the reason is missing, blank or short.
export const adminReason = z.string({ error: MESSAGE }).trim().min(10, MESSAGE).max(500);

import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";

const requests = new AsyncLocalStorage();

export function withAuthAudit(handler) {
    return (...args) => requests.run({ requestId: randomUUID(), start: Date.now() }, async () => {
        const response = await handler(...args);
        response.headers.set("X-Request-Id", requests.getStore().requestId);
        return response;
    });
}

/**
 * Structured audit log for authentication events. One JSON line per event on stdout.
 *
 * Only identifiers go in here: never tokens, cookies, passwords or idempotency keys.
 */
const ALLOWED_FIELDS = ["userId", "sessionId", "ip", "reason", "status", "provider", "count", "outboxId", "requestId", "stage", "retryable", "durationMs"];

export function auditAuth(event, fields = {}) {
    const entry = { type: "auth_audit", event, at: new Date().toISOString() };

    const trace = requests.getStore();
    if (trace) Object.assign(entry, { requestId: trace.requestId, durationMs: Date.now() - trace.start });

    for (const key of ALLOWED_FIELDS) {
        if (fields[key] !== undefined && fields[key] !== null) entry[key] = fields[key];
    }

    const line = JSON.stringify(entry);
    if (event.endsWith(".failed") || event.endsWith(".reuse_detected")) console.warn(line);
    else console.info(line);
}

/**
 * The underlying error behind an AUTH_UNAVAILABLE answer. Only name, code and message: a driver
 * error's `detail` / `where` / parameters can hold row values. `cause`: the network code a Neon HTTP
 * error keeps in `sourceError.cause` (its own message is only "fetch failed").
 */
export function logAuthCause(stage, error) {
    const cause = (error?.sourceError ?? error)?.cause?.code;
    // pg quotes the offending value in some messages (22P02): keep the wording, blank the value.
    const message = typeof error?.message === "string" ? error.message.replace(/"[^"]*"/g, '"…"') : error?.message;
    console.error("[auth] unavailable", { stage, name: error?.name, code: error?.code, message, ...(cause && { cause }) });
}

export default auditAuth;

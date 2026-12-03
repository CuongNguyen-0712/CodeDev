"use client";

import { useEffect, useReducer, useRef, useState } from "react";

import { createDraftAction, saveDraftAction } from "@/actions/blog.actions";
import { callAction } from "@/lib/actionResult";
import { createQueue } from "@/lib/blog/autosaveQueue.mjs";
import { deleteLocalDraft, moveLocalDraft, writeLocalDraft } from "@/lib/blog/draftStore";

const LOCAL_THROTTLE_MS = 500;
// The states with something the server does not have yet: the leave guards ask in these.
// `blocked` too: the server refused the save, so the text exists only here.
export const UNSAVED = new Set(["dirty", "saving", "error", "conflict", "invalid", "blocked"]);
const schedule = (fn, ms) => {
    const timer = setTimeout(fn, ms);
    return () => clearTimeout(timer);
};
// Content is always built as { title, body, tags, coverUrl }, so key order is stable for the comparison.
const contentOf = ({ title = "", body = "", tags = [], coverUrl = null } = {}) => ({ title, body, tags, coverUrl });
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
// Before /blog/new has a draft there is no queue: a failed create reads as "error" so Retry can run it again.
const stateOf = (s) => ({ id: s.id, status: s.queue?.status ?? (s.error ? "error" : "idle"), version: s.queue?.version ?? s.version, error: s.error });

// A draft created on /blog/new is handed to the /blog/edit/<id> page that replaces it: same queue, no reload.
const sessions = new Map();
export function draftHandoff(id) {
    const session = sessions.get(id);
    return session ? { ...session.content, version: session.queue?.version ?? session.version, savedAt: session.savedAt } : null;
}

function writeLocal(s) {
    if (s.localTimer) return;
    s.localTimer = setTimeout(() => {
        s.localTimer = null;
        writeLocalDraft(s.id ?? "new", { ...s.content, baseVersion: s.queue?.version ?? s.version, updatedAt: new Date().toISOString() });
    }, LOCAL_THROTTLE_MS);
}

function openQueue(s) {
    return createQueue({
        version: s.version,
        now: Date.now,
        schedule: (fn, ms) => schedule(() => { fn(); s.notify(); }, ms),
        save: async (content, { expectedVersion }) => {
            const checkpoint = s.checkpoint;
            s.checkpoint = false;
            s.notify();
            try {
                const result = await callAction(() => saveDraftAction({
                    id: s.id, expectedVersion, ...content, coverUrl: content.coverUrl || null, checkpoint,
                }));
                s.error = null;
                s.savedAt = result.savedAt;
                // The local copy goes once the server holds exactly what it held; otherwise it is rewritten
                // on the new server version, so a reload still offers it instead of calling it stale.
                if (same(content, s.content)) {
                    clearTimeout(s.localTimer);
                    s.localTimer = null;
                    deleteLocalDraft(s.id);
                } else writeLocal(s);
                return result;
            } catch (error) {
                s.error = error;
                throw error;
            } finally {
                // The queue applies the result a few microtasks after this promise settles.
                setTimeout(() => s.notify(), 0);
            }
        },
    });
}

// Mount: own the session (and its queue), save on tab hide, retry when back online. Returns the unmount.
function attach(s, notify) {
    clearTimeout(s.disposer);
    s.attached = true;
    if (sessions.get(s.id) === s) sessions.delete(s.id);
    s.notify = notify;
    // Also the way back for a page the router kept hidden (React Activity under cacheComponents): its queue was retired when it hid.
    if (s.id && !s.queue) s.queue = openQueue(s);
    const onHidden = () => { if (document.visibilityState === "hidden") s.queue?.flush(); };
    const onOnline = () => { if (s.queue?.status === "error") s.queue.flush(); };
    document.addEventListener("visibilitychange", onHidden);
    window.addEventListener("online", onOnline);
    return () => {
        document.removeEventListener("visibilitychange", onHidden);
        window.removeEventListener("online", onOnline);
        s.notify = () => {};
        s.attached = false;
        // The queue is disposed a tick later, so a Strict Mode re-run or the edit page adopting a new draft can keep it.
        s.disposer = setTimeout(() => {
            if (sessions.get(s.id) === s) sessions.delete(s.id);
            const queue = s.queue;
            if (!queue) return;
            // Retired, not just stopped: a page shown again opens a new queue from the last saved version.
            // Shown again while the last save was in flight: that mount keeps using this queue.
            const retire = () => {
                if (s.attached || s.queue !== queue) return;
                s.version = queue.version;
                queue.dispose();
                s.queue = null;
            };
            // Leaving with unsaved text: one last save before the queue stops (flush waits out a save in flight first).
            if (["dirty", "error", "saving"].includes(queue.status)) queue.flush().finally(retire);
            else retire();
        }, 0);
    };
}

/**
 * Autosave for one post's working draft. `postId` null is /blog/new: the draft is created on the first
 * non-empty title or body, then `onCreated(id)` runs. Returns the queue state and stable actions.
 */
export function useDraftAutosave({ postId, initialDraft, onCreated }) {
    const [, notify] = useReducer((n) => n + 1, 0);
    // A mutable session read through `notify`: the queue lives outside React, as an external store does.
    const [s] = useState(() => {
        const content = contentOf(initialDraft);
        return sessions.get(postId) ?? {
            id: postId ?? null, content, sent: content, version: initialDraft?.version ?? 0, savedAt: initialDraft?.savedAt ?? null,
            queue: null, checkpoint: false, error: null, creating: null, localTimer: null, disposer: null, attached: false, notify: () => {},
        };
    });
    const created = useRef(onCreated);
    useEffect(() => { created.current = onCreated; });

    const [api] = useState(() => {
        const create = () => {
            if (s.id) return Promise.resolve();
            if (s.creating || !(s.content.title.trim() || s.content.body.trim())) return s.creating ?? Promise.resolve();
            s.creating = callAction(() => createDraftAction()).then(async ({ id, version }) => {
                s.id = id;
                s.version = version;
                s.error = null;
                await moveLocalDraft("new", id);
                s.queue = openQueue(s);
                s.queue.change(s.content);
                sessions.set(id, s);
                s.notify();
                created.current?.(id);
            }, (error) => {
                s.creating = null; // the next keystroke or Retry tries again
                s.error = error;
                s.notify();
            });
            return s.creating;
        };
        return {
            change(next) {
                const content = contentOf(next);
                s.content = content;
                if (same(content, s.sent)) return;
                s.sent = content;
                writeLocal(s);
                if (!s.id) return void create();
                s.queue?.change(content);
                s.notify();
            },
            async flush() {
                await create();
                await s.queue?.flush();
                s.notify();
                return stateOf(s);
            },
            async saveNow({ checkpoint = false } = {}) {
                await create();
                if (!s.queue) return stateOf(s);
                s.checkpoint = checkpoint;
                s.queue.change(s.content); // a manual save goes out even when nothing changed
                await s.queue.flush();
                s.checkpoint = false;
                s.notify();
                return stateOf(s);
            },
            /** A restore found a newer server draft: the conflict dialog opens with it. */
            enterConflict(draft) {
                if (!s.queue) return;
                s.queue.conflict(draft);
                s.notify();
            },
            /** The server just took `draft` ({ version, savedAt, ...content }) outside the queue, as a restore does: make it the base. */
            adopt(draft) {
                if (!s.queue) return;
                const content = contentOf({ ...draft, coverUrl: draft.coverUrl ?? null });
                // The replaced text is not copied to the conflict key: the server's restore revision keeps it, and that key may hold
                // the author's only copy of an earlier conflict.
                clearTimeout(s.localTimer);
                s.localTimer = null;
                deleteLocalDraft(s.id);
                s.content = s.sent = content;
                s.savedAt = draft.savedAt;
                s.error = null;
                s.queue.adopt(draft.version, content);
                s.notify();
            },
            /** "server": adopt the server copy and return its content for the editor; "mine": overwrite the server with ours. */
            resolveConflict(choice) {
                const server = s.queue?.serverDraft;
                if (!server) return null;
                if (choice === "mine") {
                    s.queue.resolveConflict(server.version, { keepMine: true });
                    s.notify();
                    return null;
                }
                const content = contentOf({ ...server, coverUrl: server.coverUrl ?? null });
                // Our copy moves to its own key (the recovery banner shows it on the next open); the plain key held the same text.
                writeLocalDraft(`${s.id}:conflict`, { ...s.content, baseVersion: s.queue.version, updatedAt: new Date().toISOString() });
                clearTimeout(s.localTimer);
                s.localTimer = null;
                deleteLocalDraft(s.id);
                s.content = s.sent = content;
                s.savedAt = server.savedAt;
                s.queue.resolveConflict(server.version, { keepMine: false });
                s.notify();
                return content;
            },
        };
    });

    useEffect(() => attach(s, notify), [s]);

    const { status, version } = stateOf(s);

    // The browser's own prompt on tab close or reload, only while the server is behind.
    const unsaved = UNSAVED.has(status);
    useEffect(() => {
        if (!unsaved) return;
        const warn = (event) => { event.preventDefault(); event.returnValue = ""; };
        window.addEventListener("beforeunload", warn);
        return () => window.removeEventListener("beforeunload", warn);
    }, [unsaved]);

    return {
        ...api,
        id: s.id,
        status,
        version,
        savedAt: s.savedAt,
        error: s.error,
        conflict: status === "conflict" ? s.queue.serverDraft : null,
        blockedReason: status === "blocked" ? s.error : null,
    };
}

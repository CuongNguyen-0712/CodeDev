// The editor's local copy of a draft, in IndexedDB (DB `codedev-blog`, store `drafts`, key: post id or "new").
// Value: { title, body, tags, coverUrl, baseVersion, updatedAt }. Every call resolves (null / no-op) when
// IndexedDB is missing or fails: the local copy is a safety net, never a reason for the editor to break.
const DB = "codedev-blog";
const STORE = "drafts";

let opening = null;
function open() {
    if (typeof indexedDB === "undefined") return Promise.resolve(null);
    opening ??= new Promise((resolve) => {
        try {
            const request = indexedDB.open(DB, 1);
            request.onupgradeneeded = () => request.result.createObjectStore(STORE);
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => resolve(null);
            request.onblocked = () => resolve(null);
        } catch {
            resolve(null);
        }
    }).then((db) => {
        if (!db) opening = null; // a later call may try again
        return db;
    });
    return opening;
}

async function run(mode, work) {
    const db = await open();
    if (!db) return null;
    return new Promise((resolve) => {
        try {
            const tx = db.transaction(STORE, mode);
            const result = work(tx.objectStore(STORE));
            tx.oncomplete = () => resolve(result?.result ?? null);
            tx.onerror = () => resolve(null);
            tx.onabort = () => resolve(null);
        } catch {
            resolve(null);
        }
    });
}

export const readLocalDraft = (key) => run("readonly", (store) => store.get(key));
export const writeLocalDraft = async (key, value) => { await run("readwrite", (store) => store.put(value, key)); };
export const deleteLocalDraft = async (key) => { await run("readwrite", (store) => store.delete(key)); };
export async function moveLocalDraft(fromKey, toKey) {
    const value = await readLocalDraft(fromKey);
    if (value) await writeLocalDraft(toKey, value);
    await deleteLocalDraft(fromKey);
}

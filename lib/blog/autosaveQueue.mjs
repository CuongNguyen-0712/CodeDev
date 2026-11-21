// Autosave state machine. Pure: save/now/schedule are injected. `schedule(fn, ms)` returns a cancel function.
// save(content, { expectedVersion, seq }) resolves { version, savedAt } or rejects with an error carrying `.status`.
export const DEBOUNCE_MS = 1500;
export const MAX_WAIT_MS = 10000;
export const RETRY_DELAYS = [2000, 4000, 8000, 16000, 30000];
const RATE_LIMIT_DEFAULT_MS = 30000;

export function createQueue({ save, now, schedule, version = 0 }) {
    let status = "idle";
    let content = null;
    let changes = 0; // bumped on every change(); a save snapshots it to know if newer edits arrived meanwhile
    let firstChangeAt = null;
    let seq = 0;
    let appliedSeq = 0;
    let inflight = null; // { seq, changes, promise }
    let cancel = null;
    let retries = 0;
    let serverDraft = null;
    let ver = version;

    const stopped = () => status === "conflict" || status === "blocked";
    const clearTimer = () => {
        cancel?.();
        cancel = null;
    };
    const arm = (ms) => {
        clearTimer();
        cancel = schedule(() => {
            cancel = null;
            if (!inflight && !stopped()) start();
        }, ms);
    };
    const armDebounce = () => arm(Math.min(DEBOUNCE_MS, Math.max(0, firstChangeAt + MAX_WAIT_MS - now())));

    function start() {
        clearTimer();
        const mySeq = ++seq;
        const snapshot = { seq: mySeq, changes };
        firstChangeAt = null;
        status = "saving";
        let call;
        try {
            call = Promise.resolve(save(content, { expectedVersion: ver, seq: mySeq }));
        } catch (error) {
            call = Promise.reject(error);
        }
        snapshot.promise = call.then(
            (result) => api.onResult(mySeq, result),
            (error) => api.onResult(mySeq, { error }),
        );
        inflight = snapshot;
        return snapshot.promise;
    }

    function fail(error) {
        const code = error?.errorCode ?? error?.code;
        const s = error?.status;
        if (s === 409 && code !== "APPEAL_PENDING" && error.details?.draft) {
            serverDraft = error.details.draft;
            status = "conflict";
        } else if (s === 409 || s === 403 || s === 404) status = "blocked";
        else if (s === 429) {
            status = "error";
            arm(error.retryAfter > 0 ? error.retryAfter * 1000 : RATE_LIMIT_DEFAULT_MS);
        } else {
            status = "error";
            arm(RETRY_DELAYS[Math.min(retries++, RETRY_DELAYS.length - 1)]);
        }
    }

    const api = {
        get status() {
            return status;
        },
        get version() {
            return ver;
        },
        get serverDraft() {
            return serverDraft;
        },
        change(next) {
            content = next;
            changes++;
            if (stopped()) return;
            firstChangeAt ??= now();
            // While saving or waiting to retry, the in-flight save or the scheduled retry carries the change.
            if (inflight) return;
            if (status === "error") return;
            status = "dirty";
            armDebounce();
        },
        /** Save now (cancels debounce/retry waits); resolves once nothing is in flight or pending. */
        async flush() {
            if (inflight) await inflight.promise;
            if (!stopped() && (status === "dirty" || status === "error")) await start();
        },
        onResult(resultSeq, result) {
            if (!result.error && result.version > ver) ver = result.version; // never lower, even for stale results
            if (resultSeq < appliedSeq || (inflight && resultSeq < inflight.seq)) return;
            const mine = inflight?.seq === resultSeq ? inflight : null;
            if (mine) inflight = null;
            appliedSeq = resultSeq;
            if (result.error) return fail(result.error);
            retries = 0;
            if (mine && changes > mine.changes) {
                status = "dirty";
                armDebounce();
            } else status = "saved";
        },
    };
    return api;
}

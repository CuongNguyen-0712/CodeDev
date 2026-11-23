// Wake every waiting operation once. The gate stays closed until each caller finishes.
const pending = new Map();
const listeners = new Set();
const notify = () => listeners.forEach((listener) => listener());

export function subscribeRecovery(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

export const recoveryState = () => Array.from(pending.values()).at(-1)?.state ?? null;

export function beginRecovery(state) {
    const id = Symbol();
    const entry = { state };
    pending.set(id, entry);
    notify();
    return {
        wait(reason) {
            entry.state = reason;
            const waiting = new Promise((resolve) => { entry.resume = resolve; });
            notify();
            return waiting;
        },
        finish() {
            pending.delete(id);
            notify();
        },
    };
}

export function retryRecovery() {
    for (const entry of pending.values()) {
        if (entry.resume) {
            entry.state = "checking";
            entry.resume();
            entry.resume = null;
        }
    }
    notify();
}

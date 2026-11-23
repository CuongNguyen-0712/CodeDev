import { markSigningOut } from "./authSignal";

let current = null;
let inFlight = null;
const listeners = new Set();

export const logoutState = () => current;
export function subscribeLogout(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
}

function publish(value) {
    current = value;
    for (const fn of listeners) fn();
}

export function resetLogout() {
    inFlight = null;
    publish(null);
    markSigningOut(false);
}

// Keep the retry and destination alive when the menu or account-switch dialog unmounts.
export function startLogout(sessionId, run) {
    if (inFlight) return inFlight;
    if (current?.phase === "pending") return Promise.resolve();
    markSigningOut();
    const operation = { sessionId, startedAt: performance.now(), phase: "pending", retry: () => startLogout(sessionId, run) };
    publish(operation);
    const attempt = Promise.resolve().then(() => run(operation)).catch(error => {
        if (current === operation) publish({ ...operation, phase: "unconfirmed" });
        throw error;
    }).finally(() => { if (inFlight === attempt) inFlight = null; });
    inFlight = attempt;
    return attempt;
}

// Local timings are available in the browser's Performance panel, without user identifiers.
export function measureLogout(stage) {
    if (!current || !globalThis.performance?.measure) return;
    const name = "auth.logout." + stage;
    performance.clearMeasures(name);
    performance.measure(name, { start: current.startedAt });
}

export function retryLogout() {
    if (current?.phase === "unconfirmed") current.retry().catch(() => {});
}

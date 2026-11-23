/**
 * Tab-local flag raised while this tab is signing itself out, so the realtime
 * `session-revoked` echo of our own logout is not treated as a remote revocation.
 */
let signingOut = false;
let generation = 0;
export const sessionGeneration = () => generation;

export function markSigningOut(value = true) {
    if (value && !signingOut) generation++;
    signingOut = value;
}

export function isSigningOut() {
    return signingOut;
}

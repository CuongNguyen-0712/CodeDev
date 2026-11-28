#!/usr/bin/env node
/**
 * Registers the payOS webhook URL for the channel in an env file (docs/payments.md).
 *
 *   npm run payos:webhook -- --env .env.production --origin https://<domain>
 *   --env <file>      env file with the PAYOS_* keys (default .env.local)
 *   --origin <url>    public https origin of the app; the URL sent is <origin>/api/webhooks/payments/payos
 *
 * payOS checks the URL with a sample webhook. Exit code 0 only when payOS answers code "00".
 * Never prints key values.
 */
import path from "node:path";
import { fileURLToPath } from "node:url";

import dotenv from "dotenv";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const option = (name, fallback = null) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);

const envFile = option("--env", ".env.local");
const origin = option("--origin");

if (!origin) {
    console.error("usage: payos:webhook -- --origin https://<domain> [--env <file>]");
    process.exit(1);
}
let webhookUrl;
try {
    const parsed = new URL(origin);
    if (parsed.protocol !== "https:") throw new Error("not https");
    webhookUrl = `${parsed.origin}/api/webhooks/payments/payos`;
} catch {
    console.error("--origin must be an https URL, for example https://example.com");
    process.exit(1);
}

dotenv.config({ path: path.resolve(root, envFile), quiet: true, override: true });
// Shared values (.env) under the env file above, the order Next.js uses.
dotenv.config({ path: path.resolve(root, ".env"), quiet: true });

const { PAYOS_CLIENT_ID: clientId, PAYOS_API_KEY: apiKey } = process.env;
if (!clientId || !apiKey) {
    console.error(`PAYOS_CLIENT_ID or PAYOS_API_KEY is missing in ${envFile}`);
    process.exit(1);
}

console.log(`env:     ${envFile}`);
console.log(`webhook: ${webhookUrl}`);

let response;
try {
    response = await fetch("https://api-merchant.payos.vn/confirm-webhook", {
        method: "POST",
        headers: { "content-type": "application/json", "x-client-id": clientId, "x-api-key": apiKey },
        body: JSON.stringify({ webhookUrl }),
        signal: AbortSignal.timeout(10_000),
    });
} catch (error) {
    console.error(`payOS did not answer: ${error.name}`);
    process.exit(1);
}

const body = await response.json().catch(() => ({}));
console.log(`http:    ${response.status}`);
console.log(`code:    ${body.code ?? "(none)"}`);
console.log(`desc:    ${body.desc ?? "(none)"}`);
process.exit(body.code === "00" ? 0 : 1);

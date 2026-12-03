import { appEnv, isDeployedEnv, isLocalUrl, isProductionEnv } from "./appEnv.mjs";
import { resolveStorageConfig, describeStorage } from "./storageConfig.mjs";
import { describeRoutes, mailRoutes } from "./mailConfig.mjs";

/**
 * Start-up sanity check of the environment split (called from instrumentation.js).
 * `fatal` = one environment wired to the other's services (stops a production server);
 * `errors` = missing configuration (logged; the affected feature fails on use).
 * Messages name variables only, never their values.
 */
export function checkEnvironment(env = process.env) {
    const environment = appEnv(env);
    const errors = [];
    const warnings = [];
    const fatal = [];

    const storage = resolveStorageConfig(env);
    errors.push(...storage.errors.map((message) => `storage: ${message}`));
    fatal.push(...storage.isolation.map((message) => `storage: ${message}`));
    warnings.push(...storage.warnings.map((message) => `storage: ${message}`));

    // NEXTAUTH_URL builds every link and the logo in outgoing mail.
    for (const name of ["DATABASE_URL", "NEXTAUTH_SECRET", "NEXTAUTH_URL", "REFRESH_TOKEN_HASH_SECRET"]) {
        if (!env[name]) errors.push(`${name} is not set`);
    }

    // Same decode as lib/auth.util.js recoveryKey(): a wrong length makes every refresh-token rotation throw (503).
    if (env.REFRESH_TOKEN_RECOVERY_KEY && Buffer.from(env.REFRESH_TOKEN_RECOVERY_KEY, "base64").length !== 32) {
        errors.push("REFRESH_TOKEN_RECOVERY_KEY must be 32 bytes (base64, e.g. `openssl rand -base64 32`): session refresh fails until it is fixed");
    }

    // Mail: a broken route is an error in every environment (only names, never the password).
    const mail = mailRoutes(env);
    errors.push(...mail.errors.map((message) => `mail: ${message}`));
    const gmail = mail.routes.find((route) => route.mode === "gmail");
    if (gmail && !gmail.from.endsWith("@gmail.com>")) {
        warnings.push("mail: MAIL_FROM is not a gmail.com address; Gmail only sends as the signed-in account");
    }
    // Only when the password is really empty; a half-configured Gmail is already an error above.
    if (isDeployedEnv(env) && !String(env.MAIL_PASSWORD || "").trim() && mail.routes.length === 1 && mail.routes[0].mode === "agentmail") {
        warnings.push("mail: MAIL_PASSWORD is not set: no Gmail fallback when AgentMail fails");
    }

    // Media: Cloudinary only in production; every other environment uses the local Payload CMS.
    const cloudinaryNames = ["CLOUDINARY_CLOUD_NAME", "CLOUDINARY_API_KEY", "CLOUDINARY_API_SECRET"];
    if (environment === "production") {
        const missing = cloudinaryNames.filter((name) => !env[name]);
        if (missing.length) errors.push(`${missing.join(" / ")} not set: avatar uploads are disabled in production`);
        if (env.PAYLOAD_URL) errors.push("PAYLOAD_URL is set in production: the local CMS never backs production media");
    } else {
        if (cloudinaryNames.some((name) => env[name])) warnings.push("CLOUDINARY_* is ignored outside production (media goes to the Payload CMS)");
        if (environment === "staging") {
            // Staging has no CMS of its own: uploads answer 503 (docs/environments.md).
            if (!env.PAYLOAD_URL || isLocalUrl(env.PAYLOAD_URL)) warnings.push("Avatar uploads are disabled on staging unless PAYLOAD_URL points at a reachable CMS");
        } else if (!env.PAYLOAD_URL) warnings.push("PAYLOAD_URL is not set: uploads are disabled (start the local CMS: npm run cms:up)");
    }

    if (isDeployedEnv(env)) {
        if (env.NEXTAUTH_URL && !String(env.NEXTAUTH_URL).startsWith("https://") && !isLocalUrl(env.NEXTAUTH_URL)) {
            fatal.push("NEXTAUTH_URL must use https in production");
            errors.push("NEXTAUTH_URL must use https in production");
        }
        if (!env.REFRESH_TOKEN_RECOVERY_KEY) {
            warnings.push("REFRESH_TOKEN_RECOVERY_KEY is not set (derived from REFRESH_TOKEN_HASH_SECRET)");
        }
        // Warnings only (production and staging): a fatal check would stop the next deploy.
        if (!env.AUTH_JWT_ISSUER || env.AUTH_JWT_ISSUER === "codedev") {
            warnings.push("AUTH_JWT_ISSUER is unset or the default: the default issuer is shared across environments");
        }
        if (!env.AUTH_JWT_AUDIENCE || env.AUTH_JWT_AUDIENCE === "codedev-web") {
            warnings.push("AUTH_JWT_AUDIENCE is unset or the default: the default audience is shared across environments");
        }
        if (isProductionEnv(env)) {
            if (env.AUTH_ACCEPT_LEGACY_JWT !== "false") {
                warnings.push('AUTH_ACCEPT_LEGACY_JWT is not "false": legacy JWTs without iss/aud are still accepted');
            }
            if (env.PAYMENT_MOCK_WEBHOOK_SECRET) {
                warnings.push("PAYMENT_MOCK_WEBHOOK_SECRET is set in production: the mock payment webhook should have no secret here");
            }
            for (const name of ["CRON_SECRET", "AUTH_CRON_SECRET", "HEALTH_TOKEN"]) {
                if (env[name] && String(env[name]).length < 32) warnings.push(`${name} is shorter than 32 characters: use a long random value`);
            }
            if (!env.VERCEL && !env.CLIENT_IP_HEADER) {
                warnings.push("CLIENT_IP_HEADER is not set (self-hosted): rate limits and the sign-in IP lock read client-supplied headers; set it to the header your proxy sets");
            }
            if (!env.INNGEST_SERVE_ORIGIN && !env.VERCEL) {
                warnings.push("INNGEST_SERVE_ORIGIN is not set: PUT /api/inngest registers a URL taken from the Host header");
            }
        }
        // Dev mode serves /api/inngest without checking signatures: anyone could run the background steps.
        if (env.INNGEST_DEV && !["0", "false"].includes(String(env.INNGEST_DEV).toLowerCase())) {
            fatal.push("INNGEST_DEV must not be set in production (it turns off Inngest request signing)");
        }
        // The admin second factor can be switched off for local development only.
        if (["0", "false", "off"].includes(String(env.ADMIN_MFA_REQUIRED ?? "").trim().toLowerCase())) {
            fatal.push("ADMIN_MFA_REQUIRED must not be off in production or staging (admin two-factor authentication)");
        }
        // An error, not fatal: without the key only the admin area fails (503), the learners' site keeps running.
        if (String(env.ADMIN_MFA_KEY || "").length < 32) {
            errors.push("ADMIN_MFA_KEY is not set or shorter than 32 characters: admin two-factor authentication answers 503");
        }
        if (env.ADMIN_IP_ALLOWLIST && !env.VERCEL && !env.CLIENT_IP_HEADER) {
            errors.push("ADMIN_IP_ALLOWLIST is set but no trusted client IP header (VERCEL or CLIENT_IP_HEADER): every admin request is refused");
        }
        for (const name of ["WORKFLOW_INNGEST_SIGNING_KEY", "WORKFLOW_INNGEST_EVENT_KEY"]) {
            if (env[name] && env[name] !== env[name].trim()) {
                errors.push(`${name} contains leading or trailing whitespace. Copy the key again from the Inngest environment.`);
            }
        }
        if (env.WORKFLOW_INNGEST_EVENT_KEY && !env.WORKFLOW_INNGEST_SIGNING_KEY) {
            errors.push("WORKFLOW_INNGEST_SIGNING_KEY is not set: Inngest cannot call /api/inngest, background jobs will not run");
        }
        if (!env.WORKFLOW_INNGEST_EVENT_KEY) {
            warnings.push("WORKFLOW_INNGEST_EVENT_KEY is not set: background work runs inline and the daily jobs do not run");
        }
        if (!env.HEALTH_TOKEN && !env.CRON_SECRET && !env.AUTH_CRON_SECRET) {
            warnings.push("HEALTH_TOKEN is not set: GET /api/health only answers { status }, the full report is unavailable");
        }
        if (!env.SANITY_WEBHOOK_SECRET) {
            warnings.push("SANITY_WEBHOOK_SECRET is not set: published lesson edits reach learners only when the 1 h lesson cache expires");
        }

        // Payments (names only). PAYMENT_METHODS gates new orders; webhooks follow the provider keys.
        const listed = String(env.PAYMENT_METHODS || "").split(",").map((m) => m.trim().toLowerCase()).filter(Boolean);
        const unknown = listed.filter((m) => !["vietqr", "card"].includes(m));
        if (unknown.length) errors.push("PAYMENT_METHODS has an unknown value: use vietqr and/or card");
        const methods = listed.length ? listed : ["vietqr"];
        const vietqrPayos = methods.includes("vietqr") && String(env.PAYMENT_PROVIDER || "").trim().toLowerCase() === "payos";
        // One provider name, read as a whole: "payos,stripe" matches nothing and turns VietQR off. Card always uses Stripe.
        if (methods.includes("vietqr") && !vietqrPayos) errors.push("PAYMENT_PROVIDER must be exactly payos when vietqr is in PAYMENT_METHODS: VietQR checkout answers 503");
        if (vietqrPayos) {
            const missing = ["PAYOS_CLIENT_ID", "PAYOS_API_KEY", "PAYOS_CHECKSUM_KEY"].filter((name) => !env[name]);
            if (missing.length) errors.push(`${missing.join(" / ")} not set: VietQR checkout answers 503`);
        }
        const stripeKey = String(env.STRIPE_SECRET_KEY || "");
        const keyMode = /^(?:sk|rk)_(test|live)_/.exec(stripeKey)?.[1];
        if (stripeKey && !keyMode) errors.push("STRIPE_SECRET_KEY is not a sk_/rk_ test or live key");
        if (keyMode === "test" && isProductionEnv(env)) errors.push("STRIPE_SECRET_KEY is a test key in production: card payments are off");
        if (keyMode === "live" && !isProductionEnv(env)) fatal.push("STRIPE_SECRET_KEY is a live key outside production");
        const stripeWorks = keyMode === (isProductionEnv(env) ? "live" : "test") && Boolean(env.STRIPE_WEBHOOK_SECRET);
        if (methods.includes("card") && !stripeWorks) {
            errors.push("card is in PAYMENT_METHODS but Stripe is not enabled (needs STRIPE_SECRET_KEY of the right mode and STRIPE_WEBHOOK_SECRET)");
        }
        if (methods.includes("card")) {
            // Inlined into the browser bundle at build time; a missing or other-mode key leaves the card form unusable.
            const pubMode = /^pk_(test|live)_/.exec(String(env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY || ""))?.[1];
            if (!pubMode) warnings.push("NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY is missing or not a pk_ test or live key: the card form shows as unavailable");
            else if (keyMode && pubMode !== keyMode) warnings.push("NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY and STRIPE_SECRET_KEY are in different modes (test/live): card payments fail");
        }
        if (!methods.includes("card") && stripeKey && !env.STRIPE_WEBHOOK_SECRET) {
            warnings.push("STRIPE_SECRET_KEY is set without STRIPE_WEBHOOK_SECRET: card payments off");
        }
        if ((vietqrPayos || methods.includes("card")) && !env.WORKFLOW_INNGEST_EVENT_KEY) {
            errors.push("Payments need Inngest (WORKFLOW_INNGEST_EVENT_KEY): the hourly payment reconcile does not run without it");
        }
    } else if (env.DATABASE_URL && !isLocalUrl(env.DATABASE_URL)) {
        warnings.push(`${environment} is connected to a remote database`);
    }

    return { environment, storage: describeStorage(storage), mail: mail.routes.length ? describeRoutes(mail) : "not configured", fatal, errors, warnings };
}

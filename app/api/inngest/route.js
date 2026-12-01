import { serve } from "inngest/next";

import { functions } from "@/jobs";
import { inngest } from "@/lib/inngest";

// One step runs at most a code run (lib/challenges/limits.js MAX_JOB_MS = 120s) plus grading.
export const maxDuration = 300;
/** Inngest calls this route to run every step; serve() checks WORKFLOW_INNGEST_SIGNING_KEY. */
// serveOrigin pins the URL PUT registers; unset keeps the SDK's own detection (Vercel).
export const { GET, POST, PUT } = serve({
    client: inngest,
    functions,
    ...(process.env.INNGEST_SERVE_ORIGIN ? { serveOrigin: process.env.INNGEST_SERVE_ORIGIN } : {}),
});

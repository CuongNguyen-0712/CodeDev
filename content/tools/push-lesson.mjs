#!/usr/bin/env node
/**
 * Writes every lesson document of <lesson> (lesson.sanity.json and each lesson.sanity.<locale>.json, translated
 * bodies) to Sanity as a DRAFT (drafts.<_id>), replacing any previous draft. Publish it afterwards in the Studio (/studio) or with the Sanity MCP.
 *
 * Usage: node content/tools/push-lesson.mjs <lesson folder> --env .env.production [--publish] [--force]
 * --publish writes the published document instead and removes any draft.
 * Sanity is the production lesson store (docs/payload-cms.md): the env file must say
 * APP_ENV=production or staging. Local lessons go to Payload (push-lesson-payload.mjs, payload-sync.mjs);
 * --force overrides the check.
 * Needs NEXT_PUBLIC_SANITY_PROJECT_ID, NEXT_PUBLIC_SANITY_DATASET and a write-capable SANITY_API_TOKEN.
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const require = createRequire(path.join(root, "package.json"));
const args = process.argv.slice(2);
const envFile = args.includes("--env") ? args[args.indexOf("--env") + 1] : ".env.production";
require("dotenv").config({ path: path.join(root, envFile), quiet: true });
// Shared values (.env) under the env file above, the order Next.js uses.
require("dotenv").config({ path: path.join(root, ".env"), quiet: true });

const { isDeployedEnv } = await import(new URL("../../lib/appEnv.mjs", import.meta.url).href);
if (!isDeployedEnv() && !args.includes("--force")) {
    console.error(`${envFile} is not a production or staging env (APP_ENV=${process.env.APP_ENV || "unset"}): lessons for local development go to the local Payload CMS (node content/tools/payload-sync.mjs). Use --force to write to Sanity anyway.`);
    process.exit(1);
}

const { createClient } = require("@sanity/client");
const { isExistingLesson, lessonDocFiles } = await import(new URL("./translations.mjs", import.meta.url).href);

const lessonDir = path.resolve(args[0]);
// Generated and git-ignored: build it first. Translated bodies (lesson.sanity.<locale>.json) are separate documents.
const translatedOnly = isExistingLesson(lessonDir); // existing lesson: its English document is never re-pushed
const files = lessonDocFiles(lessonDir, "sanity", { translatedOnly });
if (!translatedOnly && !files.includes("lesson.sanity.json")) throw new Error(`${path.join(lessonDir, "lesson.sanity.json")} is missing - run content/tools/build-lesson.mjs ${args[0]} first`);
const docs = files.map((f) => {
    const doc = JSON.parse(fs.readFileSync(path.join(lessonDir, f), "utf8"));
    if (!doc._id || doc._type !== "lesson") throw new Error(`${f} needs _id and _type: 'lesson'`);
    return doc;
});

const client = createClient({
    projectId: process.env.NEXT_PUBLIC_SANITY_PROJECT_ID,
    dataset: process.env.NEXT_PUBLIC_SANITY_DATASET,
    apiVersion: process.env.NEXT_PUBLIC_SANITY_API_VERSION || "2025-01-01",
    token: process.env.SANITY_API_TOKEN,
    useCdn: false,
});

for (const doc of docs) {
    if (args.includes("--publish")) {
        // Published document + no leftover draft, in one transaction (what "Publish" in the Studio does).
        await client.transaction().createOrReplace(doc).delete(`drafts.${doc._id}`).commit();
        console.log(`published: ${doc._id} in ${client.config().projectId}/${client.config().dataset}`);
    } else {
        const draft = { ...doc, _id: `drafts.${doc._id}` };
        const result = await client.createOrReplace(draft);
        console.log(`draft written: ${result._id} (rev ${result._rev}) in ${client.config().projectId}/${client.config().dataset}`);
    }
}

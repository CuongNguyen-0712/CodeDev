#!/usr/bin/env node
/**
 * Builds a lesson's Sanity document from <lesson>/lesson.source.mjs:
 *
 *   export default ({ h2, h3, p, bullets, numbered, code, callout, image, flow, challenge }, { images }) => ({
 *       _id, title, slug, description, estimatedTime, scenario, environmentSetup,
 *       content: [h2("..."), p("Text with `inline code` and **bold**."), image("race-timeline", { alt }), challenge("chal_x")],
 *   })
 *
 * `images` / `videos` come from the media manifest (content/tools/upload-media.mjs): assets.json for
 * the sanity target (Cloudinary, production), assets.local.json for the payload target (local Payload CMS). Keys are
 * derived from block positions, so rebuilding an unchanged source gives the same JSON.
 * flow("name", { alt, caption?, poster?, text? }) renders <lesson>/flows/<name>.mjs as a flowDiagram block (poster is an
 * image name; text is the translated-strings map, required in lesson.<locale>.mjs and only allowed there).
 * Answers and test cases never go here: they live in challenges.json -> Postgres.
 *
 * Usage: node content/tools/build-lesson.mjs <lesson folder> [--target sanity|payload] [--locale vi]
 *   sanity (default) -> <lesson>/lesson.sanity.json (reads assets.json)
 *   payload          -> <lesson>/lesson.payload.json (reads only assets.local.json)
 *   --locale vi      -> reads lesson.vi.mjs (same signature, no _id) and writes lesson.<target>.vi.json with
 *                       _id = localizedLessonId(<source _id>, "vi"); estimatedTime and environmentSetup come
 *                       from the English source when the translation omits them, slug becomes <English slug>-vi.
 */
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";
import { localizedLessonId } from "../../lib/localization/lessonId.js";
import { validateFlow, translateFlow } from "../../lib/flow/validate.mjs";

const argv = process.argv.slice(2);
const lessonDir = path.resolve(argv[0]);
const targetName = argv.includes("--target") ? argv[argv.indexOf("--target") + 1] : "sanity";
if (!["sanity", "payload"].includes(targetName)) throw new Error(`--target must be sanity or payload, got "${targetName}"`);
const locale = argv.includes("--locale") ? argv[argv.indexOf("--locale") + 1] : undefined;
if (argv.includes("--locale") && (!locale || locale.startsWith("--"))) throw new Error("--locale needs a value, e.g. --locale vi");
if (locale) {
    localizedLessonId("", locale); // throws for en / unsupported
    if (!fs.existsSync(path.join(lessonDir, `lesson.${locale}.mjs`))) throw new Error(`lesson.${locale}.mjs not found in ${lessonDir}`);
}
const manifestName = targetName === "payload" ? "assets.local.json" : "assets.json";
const assetsPath = path.join(lessonDir, manifestName);
// assets.json is the production (Cloudinary) manifest: build-course's default upload goes to the local CMS instead.
const uploadHint = targetName === "payload" ? "run upload-media.mjs" : "run upload-media.mjs <lesson> --env .env.production";
const { images = {}, videos = {} } = fs.existsSync(assetsPath) ? JSON.parse(fs.readFileSync(assetsPath, "utf8")) : {};
const { challenges = [] } = JSON.parse(fs.readFileSync(path.join(lessonDir, "challenges.json"), "utf8"));

let counter = 0;
const key = (salt = "") => createHash("sha1").update(`${++counter}:${salt}`).digest("hex").slice(0, 12);

// "Plain `code` and **bold**" -> Portable Text spans. Code inside bold ("**`npm ci` first**")
// gets both marks.
function spans(text) {
    const codeSpans = (part, marks) => part.split(/(`[^`]+`)/).filter(Boolean).map((piece) => (piece.startsWith("`") && piece.endsWith("`") && piece.length > 1
        ? { _type: "span", _key: key(piece), text: piece.slice(1, -1), marks: [...marks, "code"] }
        : { _type: "span", _key: key(piece), text: piece, marks }));
    return String(text).split(/(\*\*[^*]+\*\*)/).filter(Boolean).flatMap((part) =>
        part.startsWith("**") && part.endsWith("**") && part.length > 4 ? codeSpans(part.slice(2, -2), ["strong"]) : codeSpans(part, [])
    );
}

const block = (style, text, extra = {}) => ({ _type: "block", _key: key(text), style, markDefs: [], children: spans(text), ...extra });
const list = (listItem) => (items) => items.map((text) => block("normal", text, { listItem, level: 1 }));

// flows/*.mjs are imported up front so the (synchronous) helpers can look them up.
const flowsDir = path.join(lessonDir, "flows");
const flows = new Map();
if (fs.existsSync(flowsDir)) {
    for (const f of fs.readdirSync(flowsDir).filter((n) => n.endsWith(".mjs"))) {
        flows.set(path.basename(f, ".mjs"), (await import(pathToFileURL(path.join(flowsDir, f)).href)).default);
    }
}

const flowHelper = (renderLocale) => (name, { alt, caption, poster, text } = {}) => {
    const source = flows.get(name);
    if (!source) throw new Error(`flow "${name}": flows/${name}.mjs not found in ${lessonDir}`);
    if (!alt) throw new Error(`flow "${name}": alt is required`);
    let def = validateFlow(source, name);
    if (renderLocale) {
        if (!text) throw new Error(`flow "${name}" (${renderLocale}): text is required`);
        // translated labels can be longer, so the translated flow is validated again
        def = validateFlow(translateFlow(def, text, renderLocale, name), name);
    } else if (text) throw new Error(`flow "${name}": text is only valid with --locale`);
    const { keep, ...data } = def;
    let posterImage;
    if (poster) {
        const img = images[poster];
        if (!img) throw new Error(`image "${poster}" is not in ${manifestName} - ${uploadHint}`);
        posterImage = { url: img.url, width: img.width, height: img.height };
    }
    return { _type: "flowDiagram", _key: key(name), name, alt, ...(caption && { caption }), ...(posterImage && { poster: posterImage }), ...data };
};

const helpers = {
    h2: (text) => block("h2", text),
    h3: (text) => block("h3", text),
    p: (text) => block("normal", text),
    quote: (text) => block("blockquote", text),
    bullets: list("bullet"),
    numbered: list("number"),
    code: (language, code, filename) => ({ _type: "codeBlock", _key: key(code), language, ...(filename && { filename }), code: code.replace(/^\n/, "").replace(/\s+$/, "") }),
    callout: (type, title, content) => ({ _type: "callout", _key: key(content), type, title, content }),
    image: (name, { alt, caption }) => {
        const img = images[name];
        if (!img) throw new Error(`image "${name}" is not in ${manifestName} - ${uploadHint}`);
        return { _type: "cloudinaryImage", _key: key(name), url: img.url, publicId: img.publicId ?? img.key, alt, ...(caption && { caption }), width: img.width, height: img.height };
    },
    video: (name, { title }) => {
        const file = videos[name];
        if (!file) throw new Error(`video "${name}" is not in ${manifestName} - ${uploadHint}`);
        return { _type: "video", _key: key(name), url: file.url, title, width: file.width, height: file.height, mime: file.mime };
    },
    challenge: (challengePublicId, hint) => {
        if (!challenges.some((c) => c.publicId === challengePublicId)) throw new Error(`challenge "${challengePublicId}" is not in challenges.json`);
        return { _type: "challengeEmbed", _key: key(challengePublicId), challengePublicId, ...(hint && { hint }) };
    },
};

async function render(file, renderLocale) {
    const { default: source } = await import(pathToFileURL(path.join(lessonDir, file)).href);
    const doc = source({ ...helpers, flow: flowHelper(renderLocale) }, { images });
    // Flatten list helpers (they return arrays) and number setup steps.
    doc.content = doc.content.flat();
    if (doc.environmentSetup?.setupSteps) {
        doc.environmentSetup.setupSteps = doc.environmentSetup.setupSteps.map((step) => ({ _type: "setupStep", _key: key(step.label), ...step }));
    }
    return doc;
}

let doc = await render(locale ? `lesson.${locale}.mjs` : "lesson.source.mjs", locale);
if (locale) {
    const en = await render("lesson.source.mjs");
    if (!en._id) throw new Error("lesson.source.mjs declares no _id");
    if (doc._id) throw new Error(`lesson.${locale}.mjs must not declare _id (it is derived from lesson.source.mjs)`);
    // environmentSetup merges per field so translated setup step labels keep the English starterAssetKey / dockerImage.
    const environmentSetup = en.environmentSetup || doc.environmentSetup ? { ...en.environmentSetup, ...doc.environmentSetup } : undefined;
    // Slugs are unique per document, so a translation without its own gets the English one plus the locale.
    const slug = en.slug?.current ? { ...en.slug, current: `${en.slug.current}-${locale}` } : en.slug;
    doc = { estimatedTime: en.estimatedTime, ...(slug && { slug }), ...doc, ...(environmentSetup && { environmentSetup }), _id: localizedLessonId(en._id, locale) };
}

const embedded = new Set(doc.content.filter((b) => b._type === "challengeEmbed").map((b) => b.challengePublicId));
const missing = challenges.filter((c) => !embedded.has(c.publicId)).map((c) => c.publicId);

const target = path.join(lessonDir, `lesson.${targetName}${locale ? `.${locale}` : ""}.json`);
fs.writeFileSync(target, JSON.stringify({ _type: "lesson", published: true, ...doc }, null, 2) + "\n");
console.log(`wrote ${target} (${doc.content.length} blocks, ${embedded.size} embedded challenges${missing.length ? `; shown in Practice section: ${missing.join(", ")}` : ""})`);

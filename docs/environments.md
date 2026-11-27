# Environments

**Staging**: Vercel Preview deployments with `APP_ENV=staging`, a production build on the Neon branch `staging` (a copy of production anonymised by `npm run db:anonymize -- --env .env.staging --yes`). Staging follows the production safety rules (`isDeployedEnv()`: remote storage, real mail settings, no browser-reported grading) but allows the mock payment provider; see docs/admin-panel-plan.md 2.3.

Two deployment environments, each wired to its own services. `APP_ENV` (default: from `NODE_ENV`)
decides which; `lib/appEnv.mjs` is the single definition used by the app, the tests and `scripts/`.

| | development | production |
|---|---|---|
| Started by | `next dev`, scripts, vitest (`APP_ENV=test`) | Vercel / `next start` / Docker |
| Env files | `.env.local` > `.env` | Vercel project settings, or `.env.production` > `.env` |
| PostgreSQL | local (`pg` driver) | Neon (serverless driver) |
| Redis | local container (`npm run services:up`, `compose.yml`) | Upstash |
| Object storage | **MinIO** (`compose.yml` profile `dev`, `MINIO_ENDPOINT`) | **Neon S3** (`AWS_ENDPOINT_URL_S3`) |
| Mail | Mailpit (`compose.yml` profile `dev`, inbox `http://127.0.0.1:8025`; `AGENTMAIL_API_KEY` and `MAIL_PASSWORD` empty) | AgentMail `smtp.agentmail.to:465` (`AGENTMAIL_API_KEY` + `AGENTMAIL_FROM` = the inbox); fallback on any AgentMail error: Gmail `smtp.gmail.com:465` (`MAIL_FROM` + `MAIL_PASSWORD`) |
| Code runner | `compose.yml` profile `dev` (`CODE_RUNNER_URL=http://127.0.0.1:4100`) | optional; browser-reported grading when unset ([sandbox.md](sandbox.md)) |
| Media (images, avatars, lesson videos) | local Payload CMS `media` collection, files in the MinIO bucket `S3_MEDIA_BUCKET` (`media`); `CLOUDINARY_*` is ignored | Cloudinary, folders `codedev/users/...` and `codedev/courses/...` (the account is production only) |
| Schema | `npm run db:migrate` | `npm run db:migrate:prod -- --yes`; `npm run db:compare` must report "in sync" |
| Buckets | `public`, `private`, `media` (Payload files) | `public`, `private` |

`.env` holds only the values that are the same locally and in production (Sanity, S3 storage,
Pusher cluster, ...); `.env.local` holds only local values. A key lives in exactly one of the two. Scripts
read their env file (default `.env.local`, or `--env .env.production`) with `.env` under it, like Next.js.

`.env.local` is loaded by `next start` too, and it sets `APP_ENV=development`: a production build
run on this machine still uses the local services. `.dockerignore` keeps every `.env*` file out of
the Docker build context (the container gets its configuration from `env_file` at run time, see
[docker.md](docker.md)), and Vercel never sees the git-ignored files.

## Guards

`instrumentation.js` checks the wiring once at server start (`lib/envCheck.mjs`), naming
variables, never values:

- **fatal in production**: storage on the development MinIO or on a local endpoint,
  `NEXTAUTH_URL` without https.
- **production, media**: `CLOUDINARY_*` is required; a `PAYLOAD_URL` is an error.
- **staging, media**: avatar uploads are disabled. Staging uses the Payload store like every
  non-production environment but has no CMS of its own, so an upload answers 503 ("Image uploads
  are not available right now"). The start-up check warns unless `PAYLOAD_URL` points at a
  reachable (non-local) CMS. Existing Cloudinary files are never deleted from staging.
- **error, logged**: a required variable is missing (`DATABASE_URL`, `NEXTAUTH_SECRET`,
  `REFRESH_TOKEN_HASH_SECRET`, storage endpoint / credentials).
- **development**: storage must be local. Remote storage needs an explicit `STORAGE_PROVIDER=s3`
  (warned at start), so test submissions never land in the production bucket by accident.
  `CLOUDINARY_*` is warned as ignored, and uploads are disabled (warned) without `PAYLOAD_URL` / `PAYLOAD_API_KEY`.

The database driver follows the host (`*.neon.tech` -> Neon driver, anything else -> `pg`;
override with `DB_DRIVER`), so production against a self-hosted PostgreSQL works as well.

`GET /api/health` reports `environment`, database, cache and storage status.

## Object storage

`lib/storageConfig.mjs` resolves the target; `lib/s3.js` (app) and the scripts use it.

| Key prefix | Bucket | Content |
|---|---|---|
| `challenges/<language>/<challenge>/starter.js`, `harness.js` | `S3_BUCKET` (`public`) | challenge files, registered in `storage.assets` |
| `coding/submissions/...` | `S3_PRIVATE_BUCKET` (`private`) | code snapshots, referenced by `challenge.code_submissions.source_snapshot` |

Keys and bucket names are identical in both environments, so data copied between them stays
consistent with the database rows.

### Development storage (MinIO)

`compose.yml` (profile `dev`) runs MinIO (S3 API `127.0.0.1:9000`, console `127.0.0.1:9001`) on a
named volume, so data survives restarts. The official `minio/minio` images are no longer
published; the service uses Chainguard's source build, pinned by digest.

| Variable (`.env.local`) | Use |
|---|---|
| `STORAGE_PROVIDER=minio` | select MinIO (default in development when `MINIO_ENDPOINT` is set) |
| `MINIO_ENDPOINT` | `http://127.0.0.1:9000` |
| `MINIO_ROOT_USER` / `MINIO_ROOT_PASSWORD` | server credentials, read by docker compose; also used by the app unless `MINIO_ACCESS_KEY` / `MINIO_SECRET_KEY` are set |
| `S3_CHAT_BUCKET` | local MinIO only: the private bucket `codedev-chat-media` holding chat images and files. Not used in production |
| `UPSTASH_BLOB_TOKEN` | production: Upstash Blob token that holds chat files. Chat images in production use `CLOUDINARY_*` (the same account as media). If either production value is missing, only that kind of attachment answers 503 (no token: files; no Cloudinary: images); the rest of the site works |

Chat attachments deploy checklist (production), before enabling attachments:

- Upstash Blob: a **private** bucket used only by chat. The browser PUTs straight to the signed URL and sends `content-type`, `cache-control`, `content-length` and `if-none-match`, so the bucket's CORS list must allow the production origin, the method `PUT` and those headers. Without it the upload fails in the browser only, never in a server test.
- Cloudinary: enable dynamic folders, because `asset_folder` is signed.
- Inngest must be enabled. Without it, failed deletes and orphan purges never run.
- Smoke test: a real browser PUT returns 200 and replaying the same PUT returns 412; a Cloudinary signed POST and a `private_download_url` render in an `<img>`.

```bash
npm run services:up            # start MinIO
npm run storage:init           # create the public / private buckets
npm run storage:sync           # copy every folder / file of the Neon buckets into MinIO
```

`storage:sync` creates missing buckets, is read-only on Neon, never deletes in MinIO, skips
unchanged objects (size + ETag) and refuses a non-local target. Re-run it to pick up new
production files. Options: `--init`, `--dry-run`, `--bucket public|private`,
`--prefix challenges/`, `--env <file>`.

## Redis cache

Redis is a cache only (PostgreSQL is the source of truth); every entry has a TTL and the app
falls back to an in-process LRU when Redis is down (`lib/cache.js`). Keys live in
`lib/cacheKeys.js`.

| Key | TTL | Data | Invalidation |
|---|---|---|---|
| `session:<id>` | <= session, max 5 min | session status | outbox on revoke (docs/auth.md) |
| `cache:course:list:<hash>` | 2 min (search 1 min) | guest catalog pages | TTL |
| `cache:course:filters` | 10 min | language / category options | TTL |
| `cache:course:<id>:details` | 5 min | guest course page | enrol / withdraw |
| `cache:roadmap:list` | 10 min | roadmap list | TTL |
| `cache:roadmap:<id>:details` | 10 min | guest roadmap page | TTL |
| `cache:lesson:<source>` | 1 h | lesson content (Sanity) | TTL |
| `challenge:file:<object key>` | 1 h | starter / harness files from storage | TTL |
| `cache:challenge:<id>:quiz-key\|coding` | 10 min | quiz answer key, coding tests (server-side only) | TTL |
| `cache:user:<id>:v<n>:*` | 1-5 min | me, overview, course / learning lists, progress, roadmap | `invalidateUserCache` bumps `user:<id>:v` on enrol, withdraw, lesson progress or visit, favourite, challenge submission, profile update |

Not cached on purpose: quiz attempts / cooldowns and coding attempt counts (rules enforced from
PostgreSQL), comments (written often, shown right after posting), and anything written in the
same request.

## Lists, filters and search

Course catalog, My learning and Roadmaps keep their search and filters in the URL
(`/course?q=react&level=beginner,advanced&rating=4&language=1`). `lib/listFilters.js` is the
contract shared by the pages, the API routes and the cache keys; its values mirror the database:

| Param | Lists | Database |
|---|---|---|
| `q` | all | `ILIKE` on title (+ instructor for courses), wildcards escaped |
| `level` | all | `level_enum` |
| `price` | course | `catalog.course.cost` (`free` = 0, `paid` > 0) |
| `rating` | course | `catalog.course.rating >= n` |
| `language`, `category` | course | `catalog.language.id`, `catalog.category.id` (options: `GET /api/course/filters`, only those with courses) |
| `status` | learning | `status_course_enum`; absent = enrolled + in progress, `all` = every status |

Results are cached per normalised query (search case-folded), see the Redis table above. The
browser keeps each query in React Query, so going back to an earlier search is instant.

## Production checklist

Set in the Vercel project (Production scope), with values distinct from development:
`APP_ENV=production`, `STORAGE_PROVIDER=s3`, `AWS_ENDPOINT_URL_S3`, `AWS_ACCESS_KEY_ID`,
`AWS_SECRET_ACCESS_KEY`, `S3_BUCKET`, `S3_PRIVATE_BUCKET`, `DATABASE_URL`, `REDIS_URL` /
`REDIS_TOKEN`, `NEXTAUTH_URL`, `NEXTAUTH_SECRET`, `REFRESH_TOKEN_HASH_SECRET`,
`REFRESH_TOKEN_RECOVERY_KEY`, `AUTH_JWT_ISSUER`, `AUTH_JWT_AUDIENCE`, `AGENTMAIL_API_KEY`,
`AGENTMAIL_FROM` (the AgentMail inbox), `MAIL_FROM` + `MAIL_PASSWORD` (the Gmail fallback; see [auth.md](auth.md)), `WORKFLOW_INNGEST_EVENT_KEY` and
`WORKFLOW_INNGEST_SIGNING_KEY` (background jobs and the daily crons, [queue-execution-plan.md](queue-execution-plan.md)),
`CRON_SECRET` (only to run `/api/internal/*` by hand), `HEALTH_TOKEN` (Bearer token for the full
`GET /api/health` report; without it the endpoint answers only `{ status }`),
`SANITY_WEBHOOK_SECRET` (see below) and `ADMIN_MFA_KEY` (32+ random characters, its own value for
production and for staging; set it before the first admin enrols in two-factor authentication).
Web push is optional: `BEAMS_INSTANCE_ID` and `NEXT_PUBLIC_BEAMS_INSTANCE_ID` (the Beams Instance
ID) plus `BEAMS_SECRET_KEY` (the Primary key, server only); without them the Settings switch shows
"Not supported" and nothing is pushed ([spec](superpowers/specs/2026-11-07-beams-web-push-design.md)).
`NEXT_PUBLIC_BEAMS_INSTANCE_ID` is inlined at build time: after adding or changing it, redeploy
(Vercel: Redeploy without the build cache). A 503 from `/api/pusher/beams-auth` means the two
server variables are missing in that deployment.
Payments ([payments.md](payments.md)): `PAYMENT_PROVIDER=payos`, `PAYMENT_METHODS=vietqr`, `PAYOS_CLIENT_ID`,
`PAYOS_API_KEY`, `PAYOS_CHECKSUM_KEY`; then register the webhook with `npm run payos:webhook -- --env .env.production --origin https://<domain>`.
Card stays off until `STRIPE_WEBHOOK_SECRET` is set and `card` is added to `PAYMENT_METHODS`; `STRIPE_SECRET_KEY` must be `sk_live_` / `rk_live_` in production and `_test_` everywhere else.
`mock` is never enabled in production; staging keeps `PAYMENT_PROVIDER=mock`.
Outside Vercel, `CLIENT_IP_HEADER` names the one header the proxy sets to the client address.
`DB_POOL_MAX` and `DB_IDLE_TIMEOUT_MS` are optional: the pool (transactions only) defaults to 2 connections and a 5 s idle timeout
per instance on Vercel, 10 and 30 s elsewhere; point `DATABASE_URL` at the Neon `-pooler` host.
The project runs on Fluid compute: `lib/db.js` attaches the pool with `attachDatabasePool`
(`@vercel/functions`), so an instance closes idle connections before it is suspended.
Never set `MINIO_*` there.

Vercel Web Analytics and Speed Insights: enable both in the Vercel project (Project > Analytics,
Project > Speed Insights). Only learner pages (`app/[locale]`) report, and only when `VERCEL` is set;
query params `token`, `secret`, `code`, `email` and the hash are removed first (`lib/analyticsUrl.js`).

Sanity lesson webhook (sanity.io/manage > API > Webhooks), so a published lesson edit reaches
learners at once instead of when the 1 h lesson cache expires:
URL `https://<domain>/api/webhooks/sanity`, trigger on create / update / delete, filter
`_type == "lesson"`, projection `{_id, _type}`, HTTP method POST, secret = `SANITY_WEBHOOK_SECRET`.

Database role, once the baseline (`node db/tools/baseline.mjs --env .env.production`) shows no
legitimate query near the limit: `ALTER ROLE <app role> SET statement_timeout = '30s';` (single
queries over Neon HTTP do not use the pool's timeout).
`.env.local` leaves `AGENTMAIL_API_KEY` and `MAIL_PASSWORD` empty, so development mail goes to Mailpit, never to real
inboxes; `npm run mail:test -- --env <file>` checks either side.

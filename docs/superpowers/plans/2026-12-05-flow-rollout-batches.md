# Flow diagram rollout: batches for all courses

Source: `docs/superpowers/specs/2026-12-04-flow-shapes-survey.md`. Counted: rows of value H or M
whose shape the engine draws today (timeline, row, grid, system, pipeline, state). That is 101 H
and 147 M rows. Not counted: the three flows already shipped (outbox, poison, debounce) and the
13 lessons of round 1's rollout step 2, which are Batch 1. Tree, stack and `other:*` rows wait
for an engine round (list at the end).

Order follows the cells/timeline spec: H rows first, then M. Lessons of one course stay in one
batch, so a course is pushed and checked once. Batches hold at most 15 lessons.

## How every batch runs

1. Its own short plan, then subagent-driven execution: one implementer per lesson or small group,
   with a task review after each.
2. A fit pass on the lesson body first. The survey read titles and headings only, so "keeps its
   text, no flow" is a valid result for a lesson.
3. English and Vietnamese, pushed to local Payload only, never Sanity.
4. The flow-wide checks pass (Batch 0 adds them), then a browser check of every lesson in light
   and dark, at the 702 px column and at 375 px. Access for the check: the user allowed local
   grants (2026-12-05). `node scripts/flow-review-access.mjs <user public_id> <course>...` gives
   the reviewing account an admin_grant, enrols it and opens every lesson. It refuses any
   database that is not local.
5. A commit per lesson. The batch branch is merged or opened as a PR when the user says so.
   Content ships after the app release that carries the engine.

## Batch 0: engine hardening before volume

The only real timeline exposed two bugs that the unit tests missed. Timeline is the largest
family (81 rows), so these come first:

- The "0 ms" tick label sits under the last lane tag.
- At 375 px the scroller opens at the left edge, away from where the action is.
- Tests that load every `content/courses/**/flows/*.mjs`: the width budget; for timelines, every
  strip, tick label and lane tag fully drawn at each step's rest time; for every flow, a non-empty
  picture at every step through the lesson renderer (no fallback). Frame and overlap checks need
  real layout, so the browser harness does those. Each new flow is covered without new test code.

## Batch 1: round 1's 13 lessons (already approved, each replaces an image)

| course | lesson | survey shape | value |
|---|---|---|---|
| nodejs-high-performance | 01-race-condition-distributed-lock | timeline | L |
| nodejs-high-performance | 02-event-loop-async-pitfalls | stack | H |
| nodejs-high-performance | 04-idempotency-keys | system | L |
| nodejs-high-performance | 08-cache-stampede-single-flight | timeline | M |
| nodejs-high-performance | 09-streams-backpressure | row | H |
| javascript-async-architecture_2026100901 | 01-event-loop-execution-order | other:event-loop | H |
| javascript-async-architecture_2026100901 | 03-cancellable-sleep | state | M |
| javascript-async-architecture_2026100901 | 05-unhandled-rejections | timeline | M |
| javascript-async-architecture_2026100901 | 10-async-generators-pagination | pipeline | H |
| javascript-async-architecture_2026100901 | 11-web-streams-ndjson | pipeline | H |
| javascript-async-architecture_2026100901 | 12-async-queue-producer-consumer | row | H |
| javascript-async-architecture_2026100901 | 15-event-listener-leaks | system | M |
| javascript-async-architecture_2026100901 | 18-capstone-sync-client | pipeline | M |

Round 1 drew these as system scenes. Where the survey now names a better shape (row, timeline),
the author may use it. `02` and `01` keep their image if blocks and arrows do not read well.

### Batch 2: H rows, javascript-async-architecture_2026100901, kubernetes-deploy-and-operate, postgres-in-production (15 lessons; 9 timeline, 2 row, 2 state, 1 system, 1 grid)

| course | lesson | shape | value | what to animate |
|---|---|---|---|---|
| postgres-in-production | 01-connection-pools-pgbouncer | system | H | Pods x pool size vs max_connections; PgBouncer multiplexes transactions onto few server connections |
| postgres-in-production | 03-expand-contract-migrations | timeline | H | Old and new pods vs column states through six expand-contract steps |
| postgres-in-production | 04-locks-alter-table | timeline | H | ALTER waits behind report; lock queue blocks every later query |
| postgres-in-production | 06-keyset-pagination | row | H | OFFSET skips rows and shifts on insert; keyset seeks from last key |
| postgres-in-production | 07-backups-restore | timeline | H | Base backup plus WAL replay to a chosen point in time |
| postgres-in-production | 08-vacuum-bloat-metrics | grid | H | Updates leave dead tuples in pages; vacuum marks reusable, file does not shrink |
| javascript-async-architecture_2026100901 | 02-event-loop-blocking-ui-freeze | timeline | H | Long task blocks click; chunked tasks leave gaps for input |
| javascript-async-architecture_2026100901 | 04-promise-combinators | timeline | H | all, allSettled, race, any over four calls settling at different times |
| javascript-async-architecture_2026100901 | 06-concurrency-limiter | timeline | H | Eight tasks, pool of three; slots refill as tasks finish |
| javascript-async-architecture_2026100901 | 08-search-race-abortcontroller | timeline | H | Slow old request lands after new one; abort prevents stale render |
| javascript-async-architecture_2026100901 | 09-backoff-jitter-retry | timeline | H | Retry attempts per client: fixed spikes versus jitter spread |
| javascript-async-architecture_2026100901 | 17-async-state-machines | state | H | FETCH, SUCCESS, FAIL, CANCEL transitions; stale responses ignored |
| kubernetes-deploy-and-operate | 03-probes | state | H | Pod lifecycle: startup, readiness gates traffic, liveness failure restarts |
| kubernetes-deploy-and-operate | 04-rolling-updates | row | H | maxSurge/maxUnavailable: old pods replaced by new, ready counts over time |
| kubernetes-deploy-and-operate | 06-autoscaling-hpa | timeline | H | Load line vs replica count; tolerance, stabilization window prevents flapping |

### Batch 3: H rows, data-consistency-events, java-resilient-microservices, qa-performance-reliability (15 lessons; 6 timeline, 3 system, 3 row, 2 pipeline, 1 state)

| course | lesson | shape | value | what to animate |
|---|---|---|---|---|
| data-consistency-events | 01-dual-write | timeline | H | Commit then publish: crash between steps loses the event |
| data-consistency-events | 03-outbox-transaction | system | H | Order row and outbox row commit atomically in one transaction |
| data-consistency-events | 04-outbox-publisher | timeline | H | Publisher claims rows, publishes, crashes before marking; row re-sent |
| data-consistency-events | 07-ordering-by-key | row | H | Keyed events routed to partitions; same key stays ordered |
| data-consistency-events | 08-safe-replay | row | H | Replay from offset with high-water mark skipping applied events |
| data-consistency-events | 10-saga-compensation | pipeline | H | Saga steps run forward, failure triggers compensations backward |
| qa-performance-reliability | 01-latency-throughput | timeline | H | Requests in flight: latency, throughput, concurrency on one lane view |
| qa-performance-reliability | 02-percentiles | row | H | Sorted samples bar; p50 p95 p99 markers move as data is added |
| qa-performance-reliability | 03-tail-latency | timeline | H | Page with 20 calls: one slow call makes the page slow |
| qa-performance-reliability | 06-coordinated-omission | timeline | H | Generator waits on stalled response and hides queued requests |
| qa-performance-reliability | 08-find-first-bottleneck | system | H | Request path; first saturated resource caps the whole system |
| java-resilient-microservices | 01-timeouts-retry-budgets | timeline | H | Attempts with timeouts inside a deadline; backoff gaps; retry budget cutting amplification |
| java-resilient-microservices | 02-circuit-breaker | state | H | Breaker closed, open, half-open as calls fill the window |
| java-resilient-microservices | 05-transactional-outbox | system | H | Order row and event row commit together; relay claims, publishes, marks sent |
| java-resilient-microservices | 06-saga-compensations | pipeline | H | Saga steps forward, failure, compensations run newest first, pivot point |

### Batch 4: H rows, api-design-production, background-jobs-messaging, sql-data-modeling, typescript-react-frontend (15 lessons; 9 timeline, 2 state, 2 row, 2 grid)

| course | lesson | shape | value | what to animate |
|---|---|---|---|---|
| typescript-react-frontend | 07-effect-dependencies | timeline | H | Render passes compare deps with Object.is; new object identity re-fires effect |
| typescript-react-frontend | 08-find-the-render-loop | state | H | Render, effect, setState, render again loop firing requests |
| typescript-react-frontend | 09-stale-closures | timeline | H | Interval callback keeps old render's value while newer renders pass |
| typescript-react-frontend | 12-debounced-search | timeline | H | Keystrokes, debounce wait, abort, slow stale answer discarded (latest wins) |
| api-design-production | 04-cursor-pagination | row | H | Pages by cursor stay stable while rows insert, versus offset shift |
| api-design-production | 05-offset-pagination-bug | row | H | Offset pages skip and repeat rows when a row is inserted |
| api-design-production | 07-idempotency-keys | timeline | H | Two POSTs with same key: first runs, second gets stored response |
| api-design-production | 08-concurrency-etags | timeline | H | Two editors read same ETag; second write gets 412 on If-Match |
| background-jobs-messaging | 02-job-state-machine | state | H | Job states with compare-and-set transitions; late writer rejected |
| background-jobs-messaging | 03-backoff-jitter | timeline | H | Retry attempts spread on a time axis with and without jitter |
| background-jobs-messaging | 05-visibility-timeout | timeline | H | Lease expires on slow job, message reappears, second worker takes it |
| background-jobs-messaging | 09-duplicate-side-effects | timeline | H | Worker crash points between email send and mark-sent |
| sql-data-modeling | 05-joins | grid | H | Join fan-out multiplies rows; counts inflate vs pre-aggregated counts |
| sql-data-modeling | 06-aggregates-progress | grid | H | LEFT JOIN rows grouped; COUNT(*) vs COUNT(col) differ on NULL rows |
| sql-data-modeling | 09-duplicate-enrollment | timeline | H | Two requests check-then-insert interleaved; unique constraint stops second |

### Batch 5: H rows, frontend-web-performance, github-actions-ci-cd, go-cloud-native, nextjs-rendering-caching (15 lessons; 6 timeline, 3 system, 2 pipeline, 2 row, 1 grid, 1 state)

| course | lesson | shape | value | what to animate |
|---|---|---|---|---|
| github-actions-ci-cd | 01-workflow-triggers-jobs | pipeline | H | Event triggers workflow, parallel jobs, needs dependency order |
| github-actions-ci-cd | 03-test-matrix-services | grid | H | Matrix expands to parallel jobs; fail-fast cancels siblings |
| github-actions-ci-cd | 05-environments-concurrency | pipeline | H | Deploys queue in concurrency group; newer run cancels pending; approval gate |
| github-actions-ci-cd | 06-secrets-oidc-permissions | system | H | OIDC token exchange with cloud, no stored secret |
| go-cloud-native | 02-rate-limiting | row | H | Token bucket refilling, requests consume tokens, excess refused |
| go-cloud-native | 05-health-circuit-breaking | state | H | Breaker closed, open, half-open transitions on failure runs |
| go-cloud-native | 06-cache-singleflight | system | H | Concurrent misses collapse into one load via single-flight |
| go-cloud-native | 07-graceful-shutdown | timeline | H | SIGTERM, readiness off, drain in-flight, exit within grace period |
| nextjs-rendering-caching | 01-rendering-models | timeline | H | Static, ISR, dynamic: when HTML is built relative to request |
| nextjs-rendering-caching | 05-stale-page-or-data-leak | system | H | Learner A page cached, served to learner B |
| nextjs-rendering-caching | 06-ttl-swr | timeline | H | Entry fresh, stale-served while revalidating, then replaced |
| nextjs-rendering-caching | 11-streaming-suspense | timeline | H | Shell sent first, Suspense fallback replaced as slow part streams |
| frontend-web-performance | 02-long-tasks-yielding | timeline | H | One long main-thread task versus sliced tasks with input gaps |
| frontend-web-performance | 04-list-virtualization | row | H | Scrolling window: only visible rows mounted in the DOM |
| frontend-web-performance | 06-request-waterfalls | timeline | H | Sequential requests versus parallel on a network timeline |

### Batch 6: H rows, kafka-event-streaming, observability-opentelemetry, python-rag-from-scratch, react-native-offline-first, redis-patterns (15 lessons; 5 row, 4 timeline, 4 grid, 2 system)

| course | lesson | shape | value | what to animate |
|---|---|---|---|---|
| observability-opentelemetry | 04-async-context | system | H | Trace id lost crossing queue, context in message restores it |
| observability-opentelemetry | 05-find-missing-800ms | timeline | H | Trace waterfall with a gap; self time versus child time |
| observability-opentelemetry | 07-histograms-percentiles | grid | H | Cumulative buckets fill; p95 located by interpolation |
| observability-opentelemetry | 11-burn-rate-alerts | timeline | H | Long and short windows sliding; alert fires when both exceed |
| redis-patterns | 04-cache-drift | timeline | H | Two writers race; older value written last stays in cache |
| redis-patterns | 05-rate-limiter | timeline | H | Fixed window allows 2x limit at boundary; sliding window does not |
| redis-patterns | 07-leaderboard-sorted-sets | row | H | Score updates reorder sorted set; top N and rank read |
| redis-patterns | 11-stampede-hot-keys | system | H | Hot key expires, many requests hit DB at once |
| kafka-event-streaming | 01-topics-partitions-keys | grid | H | Keyed messages hash to partitions, order kept per key |
| kafka-event-streaming | 03-consumer-groups-rebalancing | grid | H | Partitions reassigned as consumers join and leave group |
| kafka-event-streaming | 04-commit-after-work | row | H | Offset pointer on log: commit before vs after work, crash replay |
| react-native-offline-first | 04-outbox-sync-queue | row | H | Offline writes queue, reconnect drains in order with backoff |
| react-native-offline-first | 05-conflict-resolution | grid | H | Two devices edit same record: last-write-wins vs field merge |
| react-native-offline-first | 06-delta-sync-cursors | row | H | Cursor advances through server changes, pulling only newer ones |
| python-rag-from-scratch | 05-context-packing | row | H | Ranked chunks fill token budget in order, skipping oversize ones |

### Batch 7: H rows, agentic-coding-practice, ai-llm-foundations, docker-nginx-ship-a-service, kotlin-mobile-architecture, nodejs-ai-engineering, python-asyncio-services, python-data-pipelines (15 lessons; 5 row, 3 timeline, 2 state, 2 pipeline, 2 system, 1 grid)

| course | lesson | shape | value | what to animate |
|---|---|---|---|---|
| kotlin-mobile-architecture | 02-screen-state-machines | state | H | Loading, content, error, empty transitions with request numbers |
| kotlin-mobile-architecture | 05-paging-cursors | row | H | Cursor pages loaded as list grows, prefetch distance triggers load |
| kotlin-mobile-architecture | 06-optimistic-rollback | timeline | H | Pending change applied locally, server rejects, rollback |
| python-data-pipelines | 01-incremental-watermarks | timeline | H | Watermark advances with overlap window, late row recaptured |
| python-data-pipelines | 05-scd-type-2 | grid | H | Dimension row closed and new version opened with validity ranges |
| python-data-pipelines | 09-orchestration-dags | state | H | DAG tasks run, one fails, trigger rules decide downstream |
| ai-llm-foundations | 01-tokens-probabilities | row | H | Sentence splits into tokens; next-token probabilities pick one; output hits max-token cut |
| ai-llm-foundations | 02-context-window | row | H | Chat grows turn by turn; trimming drops oldest, system prompt pinned |
| docker-nginx-ship-a-service | 01-dockerfile-multi-stage | pipeline | H | Build stage output copied into slim final image; the rest discarded |
| docker-nginx-ship-a-service | 08-blue-green-deploy | system | H | Upstream switch blue to green, drain, rollback; traffic follows the file |
| nodejs-ai-engineering | 07-tool-calling | system | H | Model proposes tool call, server validates and runs with session identity |
| nodejs-ai-engineering | 08-streaming | row | H | SSE chunks split mid-event and mid-UTF-8 character; buffer joins them |
| python-asyncio-services | 01-blocking-event-loop | timeline | H | One blocking call stalls all coroutines on the loop |
| python-asyncio-services | 05-queues-backpressure | row | H | Bounded queue full, producer awaits put until consumer takes |
| agentic-coding-practice | 01-how-agents-work | pipeline | H | Agent loop: plan, edit, run check, read result, repeat until green |

### Batch 8: H rows, ai-agents-mcp, nodejs-api-security, python-api-testing, system-design-capstone, terraform-infra-as-code (5 lessons; 4 timeline, 1 row)

| course | lesson | shape | value | what to animate |
|---|---|---|---|---|
| nodejs-api-security | 08-concurrent-refresh | timeline | H | Two requests present same token; one wins, other looks like replay |
| python-api-testing | 07-parallel-shared-state | timeline | H | Two parallel tests write one row; one fails intermittently |
| ai-agents-mcp | 03-agent-loop | row | H | Loop turns: model call, tool call, result appended to growing message list |
| system-design-capstone | 05-lost-update | timeline | H | Two read-modify-write requests interleave, one update lost |
| terraform-infra-as-code | 03-remote-state-locking | timeline | H | Two applies contend; lock makes the second wait |

### Batch 9: M rows, agentic-coding-practice, postgres-in-production, supply-chain-security (15 lessons; 7 system, 5 pipeline, 2 grid, 1 timeline)

| course | lesson | shape | value | what to animate |
|---|---|---|---|---|
| agentic-coding-practice | 02-spec-plan-tasks | pipeline | M | One huge task split into spec, plan, small tasks with checkpoints |
| agentic-coding-practice | 04-agent-skills | system | M | Agent scans skill descriptions, loads matching SKILL.md on demand |
| agentic-coding-practice | 05-tests-as-feedback | pipeline | M | Edit, then fast checks run first, slow ones later; failure feeds back |
| agentic-coding-practice | 06-mutation-testing | grid | M | Mutant injected into code; tests pass or fail; killed vs survived |
| agentic-coding-practice | 07-least-privilege | pipeline | M | Command string parsed into tokens; allowlist accepts or blocks each |
| agentic-coding-practice | 10-harden-vibe-coded-app | system | M | Request with user A id reads user B object; owner check blocks it |
| agentic-coding-practice | 11-secret-in-client | system | M | API key in client bundle leaks; moved behind server route |
| supply-chain-security | 01-supply-chain-risks | pipeline | M | Attack points from author to registry, CI, install, production |
| supply-chain-security | 02-lockfiles-ranges | system | M | npm install resolves range to new major; npm ci honors lockfile |
| supply-chain-security | 04-package-that-didnt-exist | system | M | Hallucinated name registered by attacker, then installed |
| supply-chain-security | 06-spot-install-scripts | system | M | Install script runs on npm install; ignore-scripts blocks it |
| supply-chain-security | 09-ci-permissions | system | M | CI token scopes; internal name resolved from public registry |
| supply-chain-security | 10-sbom-diff | grid | M | Two SBOM lists compared; added, removed, changed packages |
| supply-chain-security | 11-verify-digests | pipeline | M | Download hashed and compared with signed digest before use |
| postgres-in-production | 02-timeouts-idle-transactions | timeline | M | Idle-in-transaction holds lock, others queue behind; timeout cancels or terminates |

### Batch 10: M rows, ai-agents-mcp, frontend-web-performance, llm-evaluation-guardrails (15 lessons; 3 state, 3 system, 3 timeline, 2 row, 2 pipeline, 2 grid)

| course | lesson | shape | value | what to animate |
|---|---|---|---|---|
| ai-agents-mcp | 01-workflow-or-agent | state | M | Fixed workflow path vs agent loop choosing next step |
| ai-agents-mcp | 04-mcp-basics | system | M | Host/client/server session: initialize, list tools, call, result |
| ai-agents-mcp | 07-step-limits | state | M | Loop hitting each of four stop conditions |
| ai-agents-mcp | 08-budget-tracker | row | M | Budget drains per call; pre-check blocks the call that would overshoot |
| ai-agents-mcp | 10-permission-policy | state | M | Model proposes write, policy gates, human approves or denies |
| ai-agents-mcp | 11-untrusted-tool-output | row | M | Injected text in tool result enters context beside instructions |
| ai-agents-mcp | 14-multi-agent | system | M | Orchestrator fans out to workers, merges results, one worker fails |
| llm-evaluation-guardrails | 02-eval-runner | pipeline | M | Recorded outputs flow through assertions into a pass/fail table |
| llm-evaluation-guardrails | 03-llm-as-judge | grid | M | Judge vs human labels agreement matrix |
| llm-evaluation-guardrails | 04-regression-gate | grid | M | Old and new prompt scores per case; gate blocks a drop |
| llm-evaluation-guardrails | 05-tracing-llm-calls | timeline | M | Trace of nested spans: retrieval, model call, tokens, cost |
| llm-evaluation-guardrails | 07-prompt-injection-submission | system | M | Student code with hidden instruction hijacks grader prompt |
| llm-evaluation-guardrails | 12-guardrails-in-production | pipeline | M | Request passes budget, fallback, human-review gates |
| frontend-web-performance | 01-core-web-vitals | timeline | M | Page load timeline marking LCP, CLS shift and INP delay |
| frontend-web-performance | 07-http-caching-swr | timeline | M | Cache hit fresh, then stale served while revalidating in background |

### Batch 11: M rows, ai-llm-foundations, data-consistency-events, nodejs-high-performance (15 lessons; 7 timeline, 3 system, 2 row, 2 grid, 1 state)

| course | lesson | shape | value | what to animate |
|---|---|---|---|---|
| nodejs-high-performance | 03-optimistic-concurrency-control | timeline | M | Two writers compare-and-swap on version column, loser retries |
| nodejs-high-performance | 05-retries-timeouts-backoff | state | M | Circuit breaker closed, open, half-open transitions |
| nodejs-high-performance | 07-rate-limiting-token-bucket | row | M | Bucket refills at rate, requests spend tokens, burst then 429 |
| nodejs-high-performance | 10-cpu-bound-work | timeline | M | Main thread blocked vs work moved to worker thread |
| nodejs-high-performance | 11-graceful-shutdown | timeline | M | SIGTERM, readiness fails, drain in-flight, exit before deadline |
| nodejs-high-performance | 12-observability-event-loop-lag | timeline | M | Lag timer drifts when loop blocked; load shedding kicks in |
| data-consistency-events | 02-commit-publish-failed | system | M | DB row exists, broker never gets event, downstream stays stale |
| data-consistency-events | 05-inbox-dedup | system | M | Duplicate message hits inbox unique key and is skipped |
| data-consistency-events | 06-spot-non-idempotent-consumer | timeline | M | Same event delivered twice, points added twice |
| data-consistency-events | 09-eventual-consistency | timeline | M | Write visible on primary, read model catches up after delay |
| data-consistency-events | 11-reconciliation | grid | M | Compare source rows with projection; missing and extra rows fixed |
| data-consistency-events | 15-design-review | system | M | Enrollment, payment, certificate flow with outbox and inbox |
| ai-llm-foundations | 03-temperature-repeatability | grid | M | Probability bars reshape as temperature changes; sampled token varies per run |
| ai-llm-foundations | 04-cost-per-request | row | M | Cost per turn grows as history is resent each request |
| ai-llm-foundations | 05-latency | timeline | M | Timeline: wait, first token, then tokens streaming at generation speed |

### Batch 12: M rows, docker-nginx-ship-a-service, nodejs-ai-engineering, redis-patterns (15 lessons; 5 timeline, 4 system, 2 pipeline, 2 state, 1 row, 1 grid)

| course | lesson | shape | value | what to animate |
|---|---|---|---|---|
| redis-patterns | 02-cache-aside | system | M | Read hit, miss, load from DB, store with TTL |
| redis-patterns | 03-sessions-ttl | timeline | M | Session TTL counting down, use extends it, absolute cap |
| redis-patterns | 08-versioned-scores | row | M | Events apply, duplicate and stale versions rejected |
| redis-patterns | 09-rebuild-leaderboard | timeline | M | Build temp key, catch up from watermark, RENAME swap |
| redis-patterns | 10-duplicate-out-of-order-events | timeline | M | Late event overwrites newer score on the leaderboard |
| redis-patterns | 12-operating-redis | grid | M | Memory full, eviction policy picks which keys to drop |
| nodejs-ai-engineering | 01-llm-behind-your-api | system | M | Browser calls server gateway, key stays server side, fake model swap |
| nodejs-ai-engineering | 03-structured-output | pipeline | M | Model output passes JSON Schema validator, errors with paths, rejected |
| nodejs-ai-engineering | 04-retry-repair-fallback | state | M | Failure sorted: transient retry with backoff, permanent stop, schema repair |
| nodejs-ai-engineering | 05-timeouts-rate-limits | timeline | M | Deadline budget across attempts, 429 Retry-After wait, breaker opens |
| nodejs-ai-engineering | 10-hint-leaks-solution | pipeline | M | Code normalized (comments, names, spacing) then compared to reference tokens |
| docker-nginx-ship-a-service | 04-compose-api-postgres | system | M | Compose start order, healthy gate, then api reaches db by service name |
| docker-nginx-ship-a-service | 05-healthchecks-restart | state | M | Health probe states: starting, healthy, unhealthy, restart policy reacts |
| docker-nginx-ship-a-service | 06-nginx-reverse-proxy | system | M | Request path matched to a location, proxy_pass rewrites path, headers forwarded |
| docker-nginx-ship-a-service | 07-nginx-static-cache-limits | timeline | M | limit_req burst and nodelay: requests admitted, queued, rejected over time |

### Batch 13: M rows, python-rag-from-scratch, qa-performance-reliability, sql-data-modeling (15 lessons; 5 row, 4 timeline, 3 grid, 2 system, 1 pipeline)

| course | lesson | shape | value | what to animate |
|---|---|---|---|---|
| python-rag-from-scratch | 01-chunking-with-overlap | row | M | Window slides over words, overlap shared between chunks, stops at end |
| python-rag-from-scratch | 02-near-duplicate-detection | row | M | Shingle sets overlap, Jaccard = intersection over union vs threshold |
| python-rag-from-scratch | 04-hybrid-search-rrf | row | M | Two ranked lists merge by reciprocal rank scores into one |
| python-rag-from-scratch | 06-retrieval-evaluation | row | M | Ranked results, top-k cutoff, recall@k and reciprocal rank computed |
| python-rag-from-scratch | 08-right-docs-wrong-answer | pipeline | M | Chunk traced through retrieved, packed, answered stages; lost at packer |
| sql-data-modeling | 01-entities-relationships | grid | M | Comma-separated student_ids column becomes courses, enrollments, users rows |
| sql-data-modeling | 02-primary-foreign-keys | grid | M | Delete parent row; ON DELETE action decides fate of child rows |
| sql-data-modeling | 04-crud-basics | grid | M | WHERE clause highlights which rows an UPDATE touches, count check |
| sql-data-modeling | 08-transactions | timeline | M | Statements in autocommit vs one transaction, rollback undoes both |
| sql-data-modeling | 10-schema-migrations | timeline | M | Six expand-contract steps against old and new code versions |
| qa-performance-reliability | 04-load-profiles | timeline | M | Virtual users ramp up, hold steady, ramp down over time |
| qa-performance-reliability | 05-throughput-errors | row | M | Log lines bucketed per second into rps and error rate |
| qa-performance-reliability | 07-warm-up | timeline | M | Early slow samples excluded from steady window |
| qa-performance-reliability | 11-littles-law | system | M | Items in system equals arrival rate times time in system |
| qa-performance-reliability | 14-chaos-experiments | system | M | Inject fault, watch steady-state metric against hypothesis |

### Batch 14: M rows, java-resilient-microservices, kubernetes-deploy-and-operate, python-api-testing, system-design-capstone (15 lessons; 8 system, 3 timeline, 2 row, 1 grid, 1 state)

| course | lesson | shape | value | what to animate |
|---|---|---|---|---|
| system-design-capstone | 03-architecture-data-flow | system | M | Request path: API saves progress, async event feeds leaderboard |
| system-design-capstone | 06-leaderboard-projection | row | M | Events folded into leaderboard state; duplicate event ignored |
| system-design-capstone | 08-backpressure | row | M | Bounded submission queue rejects with Retry-After at the door |
| system-design-capstone | 09-graceful-degradation | system | M | Leaderboard down, progress still saved; breaker trips |
| system-design-capstone | 11-recovery | timeline | M | Rebuild beside live leaderboard, catch up, switch once |
| java-resilient-microservices | 03-bulkheads | system | M | Permits: report exports saturate one pool, checkout keeps its own |
| java-resilient-microservices | 04-idempotency-keys | system | M | Duplicate request claims key first; second delivery gets stored answer |
| java-resilient-microservices | 07-cache-stampede | system | M | Key expires, 800 requests hit DB; single-flight collapses them to one |
| java-resilient-microservices | 08-trace-context | system | M | traceparent propagating across services, dropped by hand-written client |
| kubernetes-deploy-and-operate | 05-requests-limits | grid | M | Pods packed on node by requests; memory limit OOM-kills, CPU limit throttles |
| kubernetes-deploy-and-operate | 07-gateway-tls-routing | system | M | Request meets Gateway listener, HTTPRoute path match picks backend |
| kubernetes-deploy-and-operate | 08-debug-crashloop | state | M | Pod state machine: restart, backoff, last state, events to read |
| kubernetes-deploy-and-operate | 09-jobs-migrations | timeline | M | Job retries with backoffLimit then fails; CronJob overlap and catch-up |
| python-api-testing | 04-consumer-driven-contracts | system | M | Consumer expectations verified against provider build |
| python-api-testing | 06-idempotency-retries | timeline | M | Retry sends same key twice; state unchanged after second |

### Batch 15: M rows, background-jobs-messaging, javascript-async-architecture_2026100901, nodejs-api-security, typescript-react-frontend (15 lessons; 5 timeline, 4 system, 2 grid, 2 row, 2 state)

| course | lesson | shape | value | what to animate |
|---|---|---|---|---|
| javascript-async-architecture_2026100901 | 07-async-await-pitfalls | timeline | M | return vs return await: finally runs before or after rejection |
| javascript-async-architecture_2026100901 | 13-debounce-throttle | timeline | M | Input burst with trailing, leading, maxWait debounce and throttle |
| javascript-async-architecture_2026100901 | 14-scheduling-time-slicing | timeline | M | Task sliced into 45 ms pieces; urgent click runs between slices |
| javascript-async-architecture_2026100901 | 16-testing-async-fake-timers | timeline | M | Fake clock jump versus awaiting microtasks between ticks |
| nodejs-api-security | 01-sessions-vs-tokens | system | M | Server session lookup versus self-contained token verify |
| nodejs-api-security | 02-cookie-flags | grid | M | Browser decides whether to send cookie per flag and request origin |
| nodejs-api-security | 03-short-lived-access-tokens | timeline | M | Token valid window with expiry and clock skew leeway |
| nodejs-api-security | 09-csrf-xss | system | M | Evil site sends cookie-bearing request; token header blocks it |
| background-jobs-messaging | 04-at-least-once | system | M | Redelivered job skipped via processed-jobs table |
| background-jobs-messaging | 08-dead-letter-queue | system | M | Failed job moves to DLQ after max attempts; redrive returns it |
| background-jobs-messaging | 10-queue-lag | row | M | Queue depth vs oldest-job age as arrival exceeds drain rate |
| background-jobs-messaging | 11-scaling-workers | row | M | Bulk job hogging workers vs per-tenant lanes |
| typescript-react-frontend | 02-typed-ui-state | state | M | Screen state union transitions: loading, error, empty, success |
| typescript-react-frontend | 04-catalog-reducer | state | M | Actions flow into reducer; filter change resets page, impossible page ignored |
| typescript-react-frontend | 11-query-keys-invalidation | grid | M | Mutation invalidates only keys it changed; cache entries refetch |

### Batch 16: M rows, api-design-production, kotlin-mobile-architecture, nextjs-rendering-caching, python-asyncio-services (15 lessons; 6 timeline, 4 grid, 3 system, 1 pipeline, 1 row)

| course | lesson | shape | value | what to animate |
|---|---|---|---|---|
| python-asyncio-services | 03-timeouts-cancellation | timeline | M | Timeout injects CancelledError into awaiting task, finally runs |
| python-asyncio-services | 04-bounded-fanout | grid | M | Semaphore admits N tasks, others wait for a free slot |
| python-asyncio-services | 08-sync-code-threads | timeline | M | Sync call offloaded to thread pool while loop keeps running |
| python-asyncio-services | 09-graceful-shutdown | timeline | M | Signal stops intake, in-flight tasks finish, then loop closes |
| kotlin-mobile-architecture | 01-udf-reducers | pipeline | M | Action goes through reducer to new state back to UI |
| kotlin-mobile-architecture | 03-one-off-events | row | M | Pending message in state survives rotation, acked by id |
| kotlin-mobile-architecture | 04-repository-cache-policies | system | M | Cache-first versus stale-while-revalidate versus network-first reads |
| kotlin-mobile-architecture | 08-viewmodel-tests | timeline | M | Virtual clock advancing; delayed coroutine fires at boundary |
| nextjs-rendering-caching | 03-hydration | timeline | M | Server HTML meets client render; mismatch text differs |
| nextjs-rendering-caching | 04-safe-cache-keys | grid | M | Request inputs mapped to cache key; missing input shares entry |
| nextjs-rendering-caching | 07-revalidate-tags | grid | M | Edit invalidates tag, entries carrying tag are dropped |
| nextjs-rendering-caching | 12-debugging-cache | system | M | Request passing browser, CDN, server, data layer cache layers |
| api-design-production | 09-rate-limit-headers | system | M | Shared-IP bucket drains; 429 with Retry-After; clients back off |
| api-design-production | 10-breaking-change | timeline | M | Expand, migrate, contract: old and new field coexist, then old removed |
| api-design-production | 11-compatibility-check | grid | M | Old and new schema compared field by field; breaking diffs flagged |

### Batch 17: M rows, ai-assisted-development, github-actions-ci-cd, kafka-event-streaming, python-data-pipelines, react-native-offline-first (15 lessons; 6 grid, 4 pipeline, 2 row, 1 system, 1 state, 1 timeline)

| course | lesson | shape | value | what to animate |
|---|---|---|---|---|
| python-data-pipelines | 02-idempotent-loads | grid | M | Rerun upserts same keys, row count stays the same |
| python-data-pipelines | 04-star-schema | grid | M | Fact table rows linked by surrogate keys to dimensions |
| python-data-pipelines | 06-dedup-events | grid | M | Duplicate event ids collapse to one row across files |
| python-data-pipelines | 08-partition-backfills | row | M | Backfill walks date partitions, each run overwrites its own |
| kafka-event-streaming | 02-idempotent-producers-acks | system | M | Producer retry with sequence number deduped by broker |
| kafka-event-streaming | 05-retries-dead-letter | pipeline | M | Message hops retry topics with delay then lands in DLT |
| kafka-event-streaming | 07-schema-evolution | grid | M | Old and new consumers reading old and new event versions |
| react-native-offline-first | 03-optimistic-updates | state | M | UI updates now, server rejects, rollback to prior state |
| react-native-offline-first | 07-lists-low-end-phones | row | M | Virtualized window of rendered rows scrolling through long list |
| react-native-offline-first | 09-feature-flags-rollouts | grid | M | Staged rollout percentage buckets users in or out |
| ai-assisted-development | 01-from-chat-to-agent | pipeline | M | Agent loop: read files, edit, run command, diff reaches reviewer |
| ai-assisted-development | 04-reading-diffs | grid | M | Unified diff hunks: -/+ lines mapped onto before/after file |
| ai-assisted-development | 06-edge-cases | timeline | M | Lessons on a UTC timeline: two same-day lessons break streak count |
| github-actions-ci-cd | 04-build-push-image | pipeline | M | Build, tag with sha, push to registry, digest returned |
| github-actions-ci-cd | 07-deploy-health-gate | pipeline | M | Deploy, health probe fails, rollback to previous version |

### Batch 18: M rows, go-cloud-native, nestjs-modular-monolith, observability-opentelemetry, terraform-infra-as-code (7 lessons; 3 grid, 2 timeline, 1 system, 1 pipeline)

| course | lesson | shape | value | what to animate |
|---|---|---|---|---|
| observability-opentelemetry | 03-trace-context | system | M | traceparent header copied and parent-id replaced per hop |
| observability-opentelemetry | 08-cardinality | grid | M | Label values multiply into series count |
| observability-opentelemetry | 10-slos | timeline | M | Good over valid events draining the error budget |
| go-cloud-native | 01-routing-middleware | pipeline | M | Request passing through nested middleware onion and back |
| go-cloud-native | 08-slog-metrics | grid | M | Request latencies fall into histogram buckets, quantile estimated |
| nestjs-modular-monolith | 08-idempotent-progress | timeline | M | Out-of-order and repeated progress updates cannot lower stored value |
| terraform-infra-as-code | 05-drift-import-moved | grid | M | State, config, reality three-way compare; moved block renames |

## Later: shapes the engine does not draw yet (22 lessons)

| course | lesson | shape | value | what to animate |
|---|---|---|---|---|
| docker-nginx-ship-a-service | 02-layer-cache-dockerignore | stack | H | Layer stack: first changed input invalidates every layer above it |
| kubernetes-deploy-and-operate | 01-deployment-service | tree | H | Deployment owns ReplicaSet owns Pods; Service selector matches labels |
| python-rag-from-scratch | 03-bm25-ranking | other:chart | M | TF saturation curve and length normalisation as k1 and b change |
| python-rag-from-scratch | 07-spot-unnormalized-cosine | other:vector-plot | M | Vectors of different lengths: dot product vs cosine ranking flips |
| api-design-production | 01-resources-methods | other:diff-document | M | PUT replacing whole resource erases fields the client did not send |
| frontend-web-performance | 05-memoization | tree | M | Parent re-render: memoized children skip, others redraw |
| llm-evaluation-guardrails | 08-data-vs-instructions | other:prompt-layout | M | Prompt layout: trusted instructions versus delimited untrusted data |
| nodejs-api-security | 06-rotation-families | tree | H | Each refresh issues child token; family chain grows |
| nodejs-api-security | 07-replay-detection | tree | H | Old token reuse revokes the entire family chain |
| qa-performance-reliability | 09-saturation-knee | other:curve | H | Latency curve flat, then bending up as load rises |
| qa-performance-reliability | 10-significant-difference | other:distribution | M | Two noisy run distributions overlap; difference within noise |
| qa-performance-reliability | 15-capacity-plan | other:curve | M | Load growth line meets capacity limit with headroom |
| github-actions-ci-cd | 02-dependency-caching | other:key-lookup | M | Cache key hit, miss, restore-keys fallback |
| github-actions-ci-cd | 08-reusable-workflows | tree | M | Caller workflows in many repos invoke one shared workflow |
| nestjs-modular-monolith | 02-providers-di | tree | M | Injector resolves constructor dependencies into a provider tree |
| nestjs-modular-monolith | 03-exports-imports | tree | M | Module boundaries: only exported providers reachable by importers |
| nestjs-modular-monolith | 10-break-circular-dependency | tree | M | Cycle between two modules broken by extracting shared port |
| python-asyncio-services | 02-taskgroup | tree | H | One child fails, siblings cancelled, group raises ExceptionGroup |
| ai-assisted-development | 07-review-ai-pr-sql-injection | other:text-splice | M | User input concatenated into SQL string changing query structure |
| go-cloud-native | 04-consistent-hashing | other:ring | H | Keys on hash ring; adding instance moves only its arc |
| nextjs-rendering-caching | 02-server-client-components | tree | H | Component tree with server/client boundary and JS shipped |
| terraform-infra-as-code | 01-resources-variables-outputs | tree | M | References building a dependency graph, resources created in order |

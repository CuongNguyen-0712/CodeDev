# Lesson survey for flow shapes

Date: 2026-12-04. Read from titles, headings and image alt text, not full lesson bodies: a map for choosing lessons, not a final list. Columns: course, lesson folder, has image() today, what to animate, shape family, value (H hard to grasp from text, M helps, L, none).

| course | lesson folder | has image() today (y/n) | what to animate (<=15 words) | shape family | value |
|---|---|---|---|---|---|
| ai-llm-foundations | 01-tokens-probabilities | n | Sentence splits into tokens; next-token probabilities pick one; output hits max-token cut | row | H |
| ai-llm-foundations | 02-context-window | n | Chat grows turn by turn; trimming drops oldest, system prompt pinned | row | H |
| ai-llm-foundations | 03-temperature-repeatability | n | Probability bars reshape as temperature changes; sampled token varies per run | grid | M |
| ai-llm-foundations | 04-cost-per-request | n | Cost per turn grows as history is resent each request | row | M |
| ai-llm-foundations | 05-latency | n | Timeline: wait, first token, then tokens streaming at generation speed | timeline | M |
| ai-llm-foundations | 06-choosing-a-model | n | none (comparison table of criteria) | none | none |
| ai-llm-foundations | 07-confident-wrong-answer | n | none (evidence reading, text/code enough) | none | none |
| ai-llm-foundations | 08-grounding-uncertainty | n | Question retrieves docs, cited answer or polite refusal | pipeline | L |
| ai-llm-foundations | 09-sensitive-data | n | none (policy/checklist) | none | none |
| ai-llm-foundations | 10-transparency-law | n | none (legal/design text) | none | none |
| docker-nginx-ship-a-service | 01-dockerfile-multi-stage | n | Build stage output copied into slim final image; the rest discarded | pipeline | H |
| docker-nginx-ship-a-service | 02-layer-cache-dockerignore | n | Layer stack: first changed input invalidates every layer above it | stack | H |
| docker-nginx-ship-a-service | 03-config-from-environment | n | One image, three environments, env values injected at run | system | L |
| docker-nginx-ship-a-service | 04-compose-api-postgres | n | Compose start order, healthy gate, then api reaches db by service name | system | M |
| docker-nginx-ship-a-service | 05-healthchecks-restart | n | Health probe states: starting, healthy, unhealthy, restart policy reacts | state | M |
| docker-nginx-ship-a-service | 06-nginx-reverse-proxy | n | Request path matched to a location, proxy_pass rewrites path, headers forwarded | system | M |
| docker-nginx-ship-a-service | 07-nginx-static-cache-limits | n | limit_req burst and nodelay: requests admitted, queued, rejected over time | timeline | M |
| docker-nginx-ship-a-service | 08-blue-green-deploy | n | Upstream switch blue to green, drain, rollback; traffic follows the file | system | H |
| java-resilient-microservices | 01-timeouts-retry-budgets | n | Attempts with timeouts inside a deadline; backoff gaps; retry budget cutting amplification | timeline | H |
| java-resilient-microservices | 02-circuit-breaker | n | Breaker closed, open, half-open as calls fill the window | state | H |
| java-resilient-microservices | 03-bulkheads | n | Permits: report exports saturate one pool, checkout keeps its own | system | M |
| java-resilient-microservices | 04-idempotency-keys | n | Duplicate request claims key first; second delivery gets stored answer | system | M |
| java-resilient-microservices | 05-transactional-outbox | n | Order row and event row commit together; relay claims, publishes, marks sent | system | H |
| java-resilient-microservices | 06-saga-compensations | n | Saga steps forward, failure, compensations run newest first, pivot point | pipeline | H |
| java-resilient-microservices | 07-cache-stampede | n | Key expires, 800 requests hit DB; single-flight collapses them to one | system | M |
| java-resilient-microservices | 08-trace-context | n | traceparent propagating across services, dropped by hand-written client | system | M |
| kubernetes-deploy-and-operate | 01-deployment-service | n | Deployment owns ReplicaSet owns Pods; Service selector matches labels | tree | H |
| kubernetes-deploy-and-operate | 02-configmaps-secrets | n | none (kubelet env/file wiring, manifest and text suffice) | none | L |
| kubernetes-deploy-and-operate | 03-probes | n | Pod lifecycle: startup, readiness gates traffic, liveness failure restarts | state | H |
| kubernetes-deploy-and-operate | 04-rolling-updates | n | maxSurge/maxUnavailable: old pods replaced by new, ready counts over time | row | H |
| kubernetes-deploy-and-operate | 05-requests-limits | n | Pods packed on node by requests; memory limit OOM-kills, CPU limit throttles | grid | M |
| kubernetes-deploy-and-operate | 06-autoscaling-hpa | n | Load line vs replica count; tolerance, stabilization window prevents flapping | timeline | H |
| kubernetes-deploy-and-operate | 07-gateway-tls-routing | n | Request meets Gateway listener, HTTPRoute path match picks backend | system | M |
| kubernetes-deploy-and-operate | 08-debug-crashloop | n | Pod state machine: restart, backoff, last state, events to read | state | M |
| kubernetes-deploy-and-operate | 09-jobs-migrations | n | Job retries with backoffLimit then fails; CronJob overlap and catch-up | timeline | M |
| nodejs-ai-engineering | 01-llm-behind-your-api | n | Browser calls server gateway, key stays server side, fake model swap | system | M |
| nodejs-ai-engineering | 02-versioned-prompts | n | none (naming/versioning convention) | none | none |
| nodejs-ai-engineering | 03-structured-output | n | Model output passes JSON Schema validator, errors with paths, rejected | pipeline | M |
| nodejs-ai-engineering | 04-retry-repair-fallback | n | Failure sorted: transient retry with backoff, permanent stop, schema repair | state | M |
| nodejs-ai-engineering | 05-timeouts-rate-limits | n | Deadline budget across attempts, 429 Retry-After wait, breaker opens | timeline | M |
| nodejs-ai-engineering | 06-the-bill-exploded | n | none (dashboard/log evidence reading) | none | L |
| nodejs-ai-engineering | 07-tool-calling | n | Model proposes tool call, server validates and runs with session identity | system | H |
| nodejs-ai-engineering | 08-streaming | n | SSE chunks split mid-event and mid-UTF-8 character; buffer joins them | row | H |
| nodejs-ai-engineering | 09-token-budgets | n | Estimate, reserve, record actual usage; reset at local midnight | timeline | L |
| nodejs-ai-engineering | 10-hint-leaks-solution | n | Code normalized (comments, names, spacing) then compared to reference tokens | pipeline | M |
| nodejs-ai-engineering | 11-caching-llm-responses | n | Cache key built from prompt version, model, input; hit or miss | pipeline | L |
| nodejs-ai-engineering | 12-testing-with-fakes | n | none (test strategy, code suffices) | none | none |
| postgres-in-production | 01-connection-pools-pgbouncer | n | Pods x pool size vs max_connections; PgBouncer multiplexes transactions onto few server connections | system | H |
| postgres-in-production | 02-timeouts-idle-transactions | n | Idle-in-transaction holds lock, others queue behind; timeout cancels or terminates | timeline | M |
| postgres-in-production | 03-expand-contract-migrations | n | Old and new pods vs column states through six expand-contract steps | timeline | H |
| postgres-in-production | 04-locks-alter-table | n | ALTER waits behind report; lock queue blocks every later query | timeline | H |
| postgres-in-production | 05-indexes-slow-queries | n | none (EXPLAIN output and index lists, text/code enough) | none | L |
| postgres-in-production | 06-keyset-pagination | n | OFFSET skips rows and shifts on insert; keyset seeks from last key | row | H |
| postgres-in-production | 07-backups-restore | n | Base backup plus WAL replay to a chosen point in time | timeline | H |
| postgres-in-production | 08-vacuum-bloat-metrics | n | Updates leave dead tuples in pages; vacuum marks reusable, file does not shrink | grid | H |
| python-rag-from-scratch | 01-chunking-with-overlap | y | Window slides over words, overlap shared between chunks, stops at end | row | M |
| python-rag-from-scratch | 02-near-duplicate-detection | y | Shingle sets overlap, Jaccard = intersection over union vs threshold | row | M |
| python-rag-from-scratch | 03-bm25-ranking | y | TF saturation curve and length normalisation as k1 and b change | other:chart | M |
| python-rag-from-scratch | 04-hybrid-search-rrf | y | Two ranked lists merge by reciprocal rank scores into one | row | M |
| python-rag-from-scratch | 05-context-packing | y | Ranked chunks fill token budget in order, skipping oversize ones | row | H |
| python-rag-from-scratch | 06-retrieval-evaluation | y | Ranked results, top-k cutoff, recall@k and reciprocal rank computed | row | M |
| python-rag-from-scratch | 07-spot-unnormalized-cosine | n | Vectors of different lengths: dot product vs cosine ranking flips | other:vector-plot | M |
| python-rag-from-scratch | 08-right-docs-wrong-answer | n | Chunk traced through retrieved, packed, answered stages; lost at packer | pipeline | M |
| sql-data-modeling | 01-entities-relationships | y | Comma-separated student_ids column becomes courses, enrollments, users rows | grid | M |
| sql-data-modeling | 02-primary-foreign-keys | y | Delete parent row; ON DELETE action decides fate of child rows | grid | M |
| sql-data-modeling | 03-normalization | y | Rename course; copies stay stale vs single stored title | grid | L |
| sql-data-modeling | 04-crud-basics | y | WHERE clause highlights which rows an UPDATE touches, count check | grid | M |
| sql-data-modeling | 05-joins | y | Join fan-out multiplies rows; counts inflate vs pre-aggregated counts | grid | H |
| sql-data-modeling | 06-aggregates-progress | y | LEFT JOIN rows grouped; COUNT(*) vs COUNT(col) differ on NULL rows | grid | H |
| sql-data-modeling | 07-constraints | y | none (static mapping of finding to constraint is enough) | none | L |
| sql-data-modeling | 08-transactions | y | Statements in autocommit vs one transaction, rollback undoes both | timeline | M |
| sql-data-modeling | 09-duplicate-enrollment | y | Two requests check-then-insert interleaved; unique constraint stops second | timeline | H |
| sql-data-modeling | 10-schema-migrations | y | Six expand-contract steps against old and new code versions | timeline | M |
| typescript-react-frontend | 01-feature-boundaries | n | none (file structure, text/code enough) | none | L |
| typescript-react-frontend | 02-typed-ui-state | n | Screen state union transitions: loading, error, empty, success | state | M |
| typescript-react-frontend | 03-catalog-pure-functions | n | none (pure functions, code enough) | none | L |
| typescript-react-frontend | 04-catalog-reducer | n | Actions flow into reducer; filter change resets page, impossible page ignored | state | M |
| typescript-react-frontend | 05-derived-state | n | none (compute during render, code enough) | none | L |
| typescript-react-frontend | 06-controlled-forms | n | none (form state, code enough) | none | none |
| typescript-react-frontend | 07-effect-dependencies | n | Render passes compare deps with Object.is; new object identity re-fires effect | timeline | H |
| typescript-react-frontend | 08-find-the-render-loop | n | Render, effect, setState, render again loop firing requests | state | H |
| typescript-react-frontend | 09-stale-closures | n | Interval callback keeps old render's value while newer renders pass | timeline | H |
| typescript-react-frontend | 10-typed-api-client | n | JSON crosses network boundary, parsed to Course or typed failure union | pipeline | L |
| typescript-react-frontend | 11-query-keys-invalidation | n | Mutation invalidates only keys it changed; cache entries refetch | grid | M |
| typescript-react-frontend | 12-debounced-search | n | Keystrokes, debounce wait, abort, slow stale answer discarded (latest wins) | timeline | H |

| course | lesson folder | has image() today (y/n) | what to animate (<=15 words) | shape family | value |
|---|---|---|---|---|---|
| agentic-coding-practice | 01-how-agents-work | n | Agent loop: plan, edit, run check, read result, repeat until green | pipeline | H |
| agentic-coding-practice | 02-spec-plan-tasks | n | One huge task split into spec, plan, small tasks with checkpoints | pipeline | M |
| agentic-coding-practice | 03-instruction-files | n | none (903-line file shrunk to 34; text and diff suffice) | none | none |
| agentic-coding-practice | 04-agent-skills | n | Agent scans skill descriptions, loads matching SKILL.md on demand | system | M |
| agentic-coding-practice | 05-tests-as-feedback | n | Edit, then fast checks run first, slow ones later; failure feeds back | pipeline | M |
| agentic-coding-practice | 06-mutation-testing | n | Mutant injected into code; tests pass or fail; killed vs survived | grid | M |
| agentic-coding-practice | 07-least-privilege | n | Command string parsed into tokens; allowlist accepts or blocks each | pipeline | M |
| agentic-coding-practice | 08-change-scope | n | Changed file paths tested against allowed and forbidden globs | grid | L |
| agentic-coding-practice | 09-cognitive-debt | n | none (habits and measures, text is enough) | none | none |
| agentic-coding-practice | 10-harden-vibe-coded-app | n | Request with user A id reads user B object; owner check blocks it | system | M |
| agentic-coding-practice | 11-secret-in-client | n | API key in client bundle leaks; moved behind server route | system | M |
| agentic-coding-practice | 12-agents-in-ci | n | Agent in CI box: scoped token, budget, PR needing human merge | system | L |
| api-design-production | 01-resources-methods | n | PUT replacing whole resource erases fields the client did not send | other:diff-document | M |
| api-design-production | 02-status-codes | n | Client decision tree: status code selects retry, fix or stop | state | L |
| api-design-production | 03-error-contract | n | Three error shapes funnel through one formatter into one shape | pipeline | L |
| api-design-production | 04-cursor-pagination | n | Pages by cursor stay stable while rows insert, versus offset shift | row | H |
| api-design-production | 05-offset-pagination-bug | n | Offset pages skip and repeat rows when a row is inserted | row | H |
| api-design-production | 06-filter-sort | n | Sort param checked against allowlist before reaching SQL | pipeline | L |
| api-design-production | 07-idempotency-keys | n | Two POSTs with same key: first runs, second gets stored response | timeline | H |
| api-design-production | 08-concurrency-etags | n | Two editors read same ETag; second write gets 412 on If-Match | timeline | H |
| api-design-production | 09-rate-limit-headers | n | Shared-IP bucket drains; 429 with Retry-After; clients back off | system | M |
| api-design-production | 10-breaking-change | n | Expand, migrate, contract: old and new field coexist, then old removed | timeline | M |
| api-design-production | 11-compatibility-check | n | Old and new schema compared field by field; breaking diffs flagged | grid | M |
| api-design-production | 12-openapi-versioning | n | Deprecation and sunset dates along a version timeline | timeline | L |
| frontend-web-performance | 01-core-web-vitals | n | Page load timeline marking LCP, CLS shift and INP delay | timeline | M |
| frontend-web-performance | 02-long-tasks-yielding | n | One long main-thread task versus sliced tasks with input gaps | timeline | H |
| frontend-web-performance | 03-debounce-throttle | n | Burst of keystrokes: debounce vs throttle fire points | timeline | H |
| frontend-web-performance | 04-list-virtualization | n | Scrolling window: only visible rows mounted in the DOM | row | H |
| frontend-web-performance | 05-memoization | n | Parent re-render: memoized children skip, others redraw | tree | M |
| frontend-web-performance | 06-request-waterfalls | n | Sequential requests versus parallel on a network timeline | timeline | H |
| frontend-web-performance | 07-http-caching-swr | n | Cache hit fresh, then stale served while revalidating in background | timeline | M |
| frontend-web-performance | 08-performance-budgets-ci | n | Bundle size per commit crossing a budget line fails CI | none | L |
| javascript-async-architecture_2026100901 | 01-event-loop-execution-order | y | Stack, microtask and task queues draining; callback order, then render | other:event-loop | H |
| javascript-async-architecture_2026100901 | 02-event-loop-blocking-ui-freeze | y | Long task blocks click; chunked tasks leave gaps for input | timeline | H |
| javascript-async-architecture_2026100901 | 03-cancellable-sleep | y | Timer and abort listener armed; first to fire disarms the other | state | M |
| javascript-async-architecture_2026100901 | 04-promise-combinators | y | all, allSettled, race, any over four calls settling at different times | timeline | H |
| javascript-async-architecture_2026100901 | 05-unhandled-rejections | y | Rejection with or without handler attached before microtasks drain | timeline | M |
| javascript-async-architecture_2026100901 | 06-concurrency-limiter | y | Eight tasks, pool of three; slots refill as tasks finish | timeline | H |
| javascript-async-architecture_2026100901 | 07-async-await-pitfalls | y | return vs return await: finally runs before or after rejection | timeline | M |
| javascript-async-architecture_2026100901 | 08-search-race-abortcontroller | y | Slow old request lands after new one; abort prevents stale render | timeline | H |
| javascript-async-architecture_2026100901 | 09-backoff-jitter-retry | y | Retry attempts per client: fixed spikes versus jitter spread | timeline | H |
| javascript-async-architecture_2026100901 | 10-async-generators-pagination | y | for await pulls one value at a time; pages fetched lazily | pipeline | H |
| javascript-async-architecture_2026100901 | 11-web-streams-ndjson | y | Chunks split mid-line; decoder and parser reassemble; backpressure | pipeline | H |
| javascript-async-architecture_2026100901 | 12-async-queue-producer-consumer | y | Bounded buffer: producers block when full, consumers wake them | row | H |
| javascript-async-architecture_2026100901 | 13-debounce-throttle | y | Input burst with trailing, leading, maxWait debounce and throttle | timeline | M |
| javascript-async-architecture_2026100901 | 14-scheduling-time-slicing | y | Task sliced into 45 ms pieces; urgent click runs between slices | timeline | M |
| javascript-async-architecture_2026100901 | 15-event-listener-leaks | y | Long-lived emitter holds listener closure to detached view; cleanup frees | system | M |
| javascript-async-architecture_2026100901 | 16-testing-async-fake-timers | y | Fake clock jump versus awaiting microtasks between ticks | timeline | M |
| javascript-async-architecture_2026100901 | 17-async-state-machines | y | FETCH, SUCCESS, FAIL, CANCEL transitions; stale responses ignored | state | H |
| javascript-async-architecture_2026100901 | 18-capstone-sync-client | y | Edits merged in outbox, sent in order, retried with backoff | pipeline | M |
| llm-evaluation-guardrails | 01-eval-sets | n | Real traffic sampled into eval-set buckets covering user types | grid | L |
| llm-evaluation-guardrails | 02-eval-runner | n | Recorded outputs flow through assertions into a pass/fail table | pipeline | M |
| llm-evaluation-guardrails | 03-llm-as-judge | n | Judge vs human labels agreement matrix | grid | M |
| llm-evaluation-guardrails | 04-regression-gate | n | Old and new prompt scores per case; gate blocks a drop | grid | M |
| llm-evaluation-guardrails | 05-tracing-llm-calls | n | Trace of nested spans: retrieval, model call, tokens, cost | timeline | M |
| llm-evaluation-guardrails | 06-pii-redaction | n | Text passes redactor; emails and ids masked before log write | pipeline | L |
| llm-evaluation-guardrails | 07-prompt-injection-submission | n | Student code with hidden instruction hijacks grader prompt | system | M |
| llm-evaluation-guardrails | 08-data-vs-instructions | n | Prompt layout: trusted instructions versus delimited untrusted data | other:prompt-layout | M |
| llm-evaluation-guardrails | 09-validate-output | n | Model output parsed and range-checked before DB write | pipeline | L |
| llm-evaluation-guardrails | 10-spot-render-html | n | Model HTML sanitized before render; script tag stripped | pipeline | L |
| llm-evaluation-guardrails | 11-solution-leak-detection | n | none (overlap matching is code, text is enough) | none | none |
| llm-evaluation-guardrails | 12-guardrails-in-production | n | Request passes budget, fallback, human-review gates | pipeline | M |
| nodejs-api-security | 01-sessions-vs-tokens | n | Server session lookup versus self-contained token verify | system | M |
| nodejs-api-security | 02-cookie-flags | n | Browser decides whether to send cookie per flag and request origin | grid | M |
| nodejs-api-security | 03-short-lived-access-tokens | n | Token valid window with expiry and clock skew leeway | timeline | M |
| nodejs-api-security | 04-hashed-refresh-tokens | n | Token hashed on store; presented token hashed and compared | pipeline | L |
| nodejs-api-security | 05-plaintext-tokens | n | none (DB leak: plaintext vs hash, code diff suffices) | none | none |
| nodejs-api-security | 06-rotation-families | n | Each refresh issues child token; family chain grows | tree | H |
| nodejs-api-security | 07-replay-detection | n | Old token reuse revokes the entire family chain | tree | H |
| nodejs-api-security | 08-concurrent-refresh | n | Two requests present same token; one wins, other looks like replay | timeline | H |
| nodejs-api-security | 09-csrf-xss | n | Evil site sends cookie-bearing request; token header blocks it | system | M |
| nodejs-api-security | 10-revocation | n | Sign out one device vs all: revoking one family or all | tree | L |
| nodejs-api-security | 11-spot-ai-cookie | n | none (document.cookie readable or not; snippet suffices) | none | none |
| nodejs-api-security | 12-threat-review | n | Sign-in flow with attack points marked per step | system | L |
| python-api-testing | 01-test-cases-from-contract | n | Contract rows expand into a test case matrix | grid | L |
| python-api-testing | 02-response-schemas | n | none (schema diff is text and code) | none | none |
| python-api-testing | 03-status-codes-errors | n | Inputs mapped to expected status and error body | grid | L |
| python-api-testing | 04-consumer-driven-contracts | n | Consumer expectations verified against provider build | system | M |
| python-api-testing | 05-test-data-fixtures | n | Factory creates data, test runs, cleanup removes it | pipeline | L |
| python-api-testing | 06-idempotency-retries | n | Retry sends same key twice; state unchanged after second | timeline | M |
| python-api-testing | 07-parallel-shared-state | n | Two parallel tests write one row; one fails intermittently | timeline | H |
| python-api-testing | 08-reports-root-cause | n | none (report walkthrough, text is enough) | none | none |
| qa-performance-reliability | 01-latency-throughput | n | Requests in flight: latency, throughput, concurrency on one lane view | timeline | H |
| qa-performance-reliability | 02-percentiles | n | Sorted samples bar; p50 p95 p99 markers move as data is added | row | H |
| qa-performance-reliability | 03-tail-latency | n | Page with 20 calls: one slow call makes the page slow | timeline | H |
| qa-performance-reliability | 04-load-profiles | n | Virtual users ramp up, hold steady, ramp down over time | timeline | M |
| qa-performance-reliability | 05-throughput-errors | n | Log lines bucketed per second into rps and error rate | row | M |
| qa-performance-reliability | 06-coordinated-omission | n | Generator waits on stalled response and hides queued requests | timeline | H |
| qa-performance-reliability | 07-warm-up | n | Early slow samples excluded from steady window | timeline | M |
| qa-performance-reliability | 08-find-first-bottleneck | n | Request path; first saturated resource caps the whole system | system | H |
| qa-performance-reliability | 09-saturation-knee | n | Latency curve flat, then bending up as load rises | other:curve | H |
| qa-performance-reliability | 10-significant-difference | n | Two noisy run distributions overlap; difference within noise | other:distribution | M |
| qa-performance-reliability | 11-littles-law | n | Items in system equals arrival rate times time in system | system | M |
| qa-performance-reliability | 12-benchmark-validity | n | none (checklist of environment, data, think time) | none | none |
| qa-performance-reliability | 13-slos-from-load-tests | n | none (mapping percentiles to SLO targets, table suffices) | none | none |
| qa-performance-reliability | 14-chaos-experiments | n | Inject fault, watch steady-state metric against hypothesis | system | M |
| qa-performance-reliability | 15-capacity-plan | n | Load growth line meets capacity limit with headroom | other:curve | M |
| supply-chain-security | 01-supply-chain-risks | n | Attack points from author to registry, CI, install, production | pipeline | M |
| supply-chain-security | 02-lockfiles-ranges | n | npm install resolves range to new major; npm ci honors lockfile | system | M |
| supply-chain-security | 03-allowlist-age | n | Dependency checked against allowlist and minimum-age gate | pipeline | L |
| supply-chain-security | 04-package-that-didnt-exist | n | Hallucinated name registered by attacker, then installed | system | M |
| supply-chain-security | 05-typosquat-detector | n | Names one edit apart from popular packages | grid | L |
| supply-chain-security | 06-spot-install-scripts | n | Install script runs on npm install; ignore-scripts blocks it | system | M |
| supply-chain-security | 07-secret-scanning | n | none (pattern and entropy rules, code and diff suffice) | none | none |
| supply-chain-security | 08-secrets-in-logs | n | none (config printer fix, code diff suffices) | none | none |
| supply-chain-security | 09-ci-permissions | n | CI token scopes; internal name resolved from public registry | system | M |
| supply-chain-security | 10-sbom-diff | n | Two SBOM lists compared; added, removed, changed packages | grid | M |
| supply-chain-security | 11-verify-digests | n | Download hashed and compared with signed digest before use | pipeline | M |
| supply-chain-security | 12-review-ai-dependencies | n | AI-suggested dependency passes checks before landing | pipeline | L |

| course | lesson folder | has image() today (y/n) | what to animate (≤15 words) | shape family | value |
|---|---|---|---|---|---|
| ai-agents-mcp | 01-workflow-or-agent | n | Fixed workflow path vs agent loop choosing next step | state | M |
| ai-agents-mcp | 02-tool-design | n | none | - | none |
| ai-agents-mcp | 03-agent-loop | n | Loop turns: model call, tool call, result appended to growing message list | row | H |
| ai-agents-mcp | 04-mcp-basics | n | Host/client/server session: initialize, list tools, call, result | system | M |
| ai-agents-mcp | 05-mcp-server-internal-data | n | none | - | none |
| ai-agents-mcp | 06-audit-log | n | none | - | none |
| ai-agents-mcp | 07-step-limits | n | Loop hitting each of four stop conditions | state | M |
| ai-agents-mcp | 08-budget-tracker | n | Budget drains per call; pre-check blocks the call that would overshoot | row | M |
| ai-agents-mcp | 09-loop-never-stops | n | none | - | none |
| ai-agents-mcp | 10-permission-policy | n | Model proposes write, policy gates, human approves or denies | state | M |
| ai-agents-mcp | 11-untrusted-tool-output | n | Injected text in tool result enters context beside instructions | row | M |
| ai-agents-mcp | 12-agent-went-rogue | n | none | - | none |
| ai-agents-mcp | 13-workflow-tools-vs-code | n | none | - | none |
| ai-agents-mcp | 14-multi-agent | n | Orchestrator fans out to workers, merges results, one worker fails | system | M |
| ai-agents-mcp | 15-evaluating-agents | n | Trajectory vs scenario set scoring | grid | L |
| background-jobs-messaging | 01-what-goes-in-a-job | n | Request returns 202 while job runs async and status URL is polled | system | L |
| background-jobs-messaging | 02-job-state-machine | n | Job states with compare-and-set transitions; late writer rejected | state | H |
| background-jobs-messaging | 03-backoff-jitter | n | Retry attempts spread on a time axis with and without jitter | timeline | H |
| background-jobs-messaging | 04-at-least-once | n | Redelivered job skipped via processed-jobs table | system | M |
| background-jobs-messaging | 05-visibility-timeout | n | Lease expires on slow job, message reappears, second worker takes it | timeline | H |
| background-jobs-messaging | 06-spot-retry-everything | n | none | - | none |
| background-jobs-messaging | 07-poison-message | n | Poison message retried at queue head blocks items behind it | row | H |
| background-jobs-messaging | 08-dead-letter-queue | n | Failed job moves to DLQ after max attempts; redrive returns it | system | M |
| background-jobs-messaging | 09-duplicate-side-effects | n | Worker crash points between email send and mark-sent | timeline | H |
| background-jobs-messaging | 10-queue-lag | n | Queue depth vs oldest-job age as arrival exceeds drain rate | row | M |
| background-jobs-messaging | 11-scaling-workers | n | Bulk job hogging workers vs per-tenant lanes | row | M |
| background-jobs-messaging | 12-operating-queues | n | none | - | none |
| github-actions-ci-cd | 01-workflow-triggers-jobs | n | Event triggers workflow, parallel jobs, needs dependency order | pipeline | H |
| github-actions-ci-cd | 02-dependency-caching | n | Cache key hit, miss, restore-keys fallback | other:key-lookup | M |
| github-actions-ci-cd | 03-test-matrix-services | n | Matrix expands to parallel jobs; fail-fast cancels siblings | grid | H |
| github-actions-ci-cd | 04-build-push-image | n | Build, tag with sha, push to registry, digest returned | pipeline | M |
| github-actions-ci-cd | 05-environments-concurrency | n | Deploys queue in concurrency group; newer run cancels pending; approval gate | pipeline | H |
| github-actions-ci-cd | 06-secrets-oidc-permissions | n | OIDC token exchange with cloud, no stored secret | system | H |
| github-actions-ci-cd | 07-deploy-health-gate | n | Deploy, health probe fails, rollback to previous version | pipeline | M |
| github-actions-ci-cd | 08-reusable-workflows | n | Caller workflows in many repos invoke one shared workflow | tree | M |
| kafka-event-streaming | 01-topics-partitions-keys | n | Keyed messages hash to partitions, order kept per key | grid | H |
| kafka-event-streaming | 02-idempotent-producers-acks | n | Producer retry with sequence number deduped by broker | system | M |
| kafka-event-streaming | 03-consumer-groups-rebalancing | n | Partitions reassigned as consumers join and leave group | grid | H |
| kafka-event-streaming | 04-commit-after-work | n | Offset pointer on log: commit before vs after work, crash replay | row | H |
| kafka-event-streaming | 05-retries-dead-letter | n | Message hops retry topics with delay then lands in DLT | pipeline | M |
| kafka-event-streaming | 06-outbox-pattern | n | none (outbox flow already animated in nodejs-high-performance/06) | - | none |
| kafka-event-streaming | 07-schema-evolution | n | Old and new consumers reading old and new event versions | grid | M |
| nestjs-modular-monolith | 01-modules-by-domain | n | none | - | none |
| nestjs-modular-monolith | 02-providers-di | n | Injector resolves constructor dependencies into a provider tree | tree | M |
| nestjs-modular-monolith | 03-exports-imports | n | Module boundaries: only exported providers reachable by importers | tree | M |
| nestjs-modular-monolith | 04-dto-validation | n | Request body filtered through whitelist pipe, unknown fields stripped | pipeline | L |
| nestjs-modular-monolith | 05-thin-controllers | n | none | - | none |
| nestjs-modular-monolith | 06-domain-errors-http | n | none | - | none |
| nestjs-modular-monolith | 07-enrollment-rules | n | none | - | none |
| nestjs-modular-monolith | 08-idempotent-progress | n | Out-of-order and repeated progress updates cannot lower stored value | timeline | M |
| nestjs-modular-monolith | 09-persistence-boundary | n | none | - | none |
| nestjs-modular-monolith | 10-break-circular-dependency | n | Cycle between two modules broken by extracting shared port | tree | M |
| nestjs-modular-monolith | 11-spot-missing-validation | n | none | - | none |
| nestjs-modular-monolith | 12-testing-modules | n | none | - | none |
| nodejs-high-performance | 01-race-condition-distributed-lock | y | Two requests interleave read-modify-write; lock serialises them | timeline | L |
| nodejs-high-performance | 02-event-loop-async-pitfalls | y | Call stack, microtask and macrotask queues draining in order | stack | H |
| nodejs-high-performance | 03-optimistic-concurrency-control | y | Two writers compare-and-swap on version column, loser retries | timeline | M |
| nodejs-high-performance | 04-idempotency-keys | y | Duplicate request replays stored first response | system | L |
| nodejs-high-performance | 05-retries-timeouts-backoff | y | Circuit breaker closed, open, half-open transitions | state | M |
| nodejs-high-performance | 06-transactional-outbox | n | DONE: flow already exists | system | none |
| nodejs-high-performance | 07-rate-limiting-token-bucket | y | Bucket refills at rate, requests spend tokens, burst then 429 | row | M |
| nodejs-high-performance | 08-cache-stampede-single-flight | y | Concurrent misses coalesce into one origin call | timeline | M |
| nodejs-high-performance | 09-streams-backpressure | y | Buffer fills to highWaterMark, write returns false, drain resumes | row | H |
| nodejs-high-performance | 10-cpu-bound-work | y | Main thread blocked vs work moved to worker thread | timeline | M |
| nodejs-high-performance | 11-graceful-shutdown | y | SIGTERM, readiness fails, drain in-flight, exit before deadline | timeline | M |
| nodejs-high-performance | 12-observability-event-loop-lag | y | Lag timer drifts when loop blocked; load shedding kicks in | timeline | M |
| python-asyncio-services | 01-blocking-event-loop | n | One blocking call stalls all coroutines on the loop | timeline | H |
| python-asyncio-services | 02-taskgroup | n | One child fails, siblings cancelled, group raises ExceptionGroup | tree | H |
| python-asyncio-services | 03-timeouts-cancellation | n | Timeout injects CancelledError into awaiting task, finally runs | timeline | M |
| python-asyncio-services | 04-bounded-fanout | n | Semaphore admits N tasks, others wait for a free slot | grid | M |
| python-asyncio-services | 05-queues-backpressure | n | Bounded queue full, producer awaits put until consumer takes | row | H |
| python-asyncio-services | 06-rate-limiting | n | Token bucket refill and spend | row | L |
| python-asyncio-services | 07-retries-jitter | n | Retry attempts with backoff and jitter | timeline | L |
| python-asyncio-services | 08-sync-code-threads | n | Sync call offloaded to thread pool while loop keeps running | timeline | M |
| python-asyncio-services | 09-graceful-shutdown | n | Signal stops intake, in-flight tasks finish, then loop closes | timeline | M |
| react-native-offline-first | 01-why-offline-first | n | none | - | none |
| react-native-offline-first | 02-local-schema-migrations | n | Version stepping v1 to v3 with ordered migrations | pipeline | L |
| react-native-offline-first | 03-optimistic-updates | n | UI updates now, server rejects, rollback to prior state | state | M |
| react-native-offline-first | 04-outbox-sync-queue | n | Offline writes queue, reconnect drains in order with backoff | row | H |
| react-native-offline-first | 05-conflict-resolution | n | Two devices edit same record: last-write-wins vs field merge | grid | H |
| react-native-offline-first | 06-delta-sync-cursors | n | Cursor advances through server changes, pulling only newer ones | row | H |
| react-native-offline-first | 07-lists-low-end-phones | n | Virtualized window of rendered rows scrolling through long list | row | M |
| react-native-offline-first | 08-background-tasks | n | none | - | none |
| react-native-offline-first | 09-feature-flags-rollouts | n | Staged rollout percentage buckets users in or out | grid | M |
| system-design-capstone | 01-requirements | n | none | - | none |
| system-design-capstone | 02-capacity-estimates | n | none | - | none |
| system-design-capstone | 03-architecture-data-flow | n | Request path: API saves progress, async event feeds leaderboard | system | M |
| system-design-capstone | 04-progress-service | n | none | - | none |
| system-design-capstone | 05-lost-update | n | Two read-modify-write requests interleave, one update lost | timeline | H |
| system-design-capstone | 06-leaderboard-projection | n | Events folded into leaderboard state; duplicate event ignored | row | M |
| system-design-capstone | 07-rate-limit-submissions | n | none (token bucket covered elsewhere) | - | none |
| system-design-capstone | 08-backpressure | n | Bounded submission queue rejects with Retry-After at the door | row | M |
| system-design-capstone | 09-graceful-degradation | n | Leaderboard down, progress still saved; breaker trips | system | M |
| system-design-capstone | 10-vertical-slice | n | Idempotent request traced API to leaderboard across hops | system | L |
| system-design-capstone | 11-recovery | n | Rebuild beside live leaderboard, catch up, switch once | timeline | M |
| system-design-capstone | 12-architecture-review-board | n | none | - | none |
| system-design-capstone | 13-failure-modes | n | none | - | none |
| system-design-capstone | 14-cost-tradeoffs | n | none | - | none |
| system-design-capstone | 15-design-doc | n | none | - | none |

| course | lesson folder | has image() today (y/n) | what to animate | shape family | value |
|---|---|---|---|---|---|
| ai-assisted-development | 01-from-chat-to-agent | n | Agent loop: read files, edit, run command, diff reaches reviewer | pipeline | M |
| ai-assisted-development | 02-spec-and-tests-first | n | none | none | none |
| ai-assisted-development | 03-context-instruction-files | n | none | none | none |
| ai-assisted-development | 04-reading-diffs | n | Unified diff hunks: -/+ lines mapped onto before/after file | grid | M |
| ai-assisted-development | 05-fake-tests | n | none | none | none |
| ai-assisted-development | 06-edge-cases | n | Lessons on a UTC timeline: two same-day lessons break streak count | timeline | M |
| ai-assisted-development | 07-review-ai-pr-sql-injection | n | User input concatenated into SQL string changing query structure | other:text-splice | M |
| ai-assisted-development | 08-swallowed-exceptions | n | none | none | none |
| ai-assisted-development | 09-review-checklist | n | Diff passing through automated checks to pass/fail gate | pipeline | L |
| ai-assisted-development | 10-packages-that-dont-exist | n | none | none | none |
| ai-assisted-development | 11-secrets-in-prompts | n | Pasted secret flowing prompt to model to logs/output | pipeline | L |
| ai-assisted-development | 12-vibe-coding-limits | n | none | none | none |
| data-consistency-events | 01-dual-write | n | Commit then publish: crash between steps loses the event | timeline | H |
| data-consistency-events | 02-commit-publish-failed | n | DB row exists, broker never gets event, downstream stays stale | system | M |
| data-consistency-events | 03-outbox-transaction | n | Order row and outbox row commit atomically in one transaction | system | H |
| data-consistency-events | 04-outbox-publisher | n | Publisher claims rows, publishes, crashes before marking; row re-sent | timeline | H |
| data-consistency-events | 05-inbox-dedup | n | Duplicate message hits inbox unique key and is skipped | system | M |
| data-consistency-events | 06-spot-non-idempotent-consumer | n | Same event delivered twice, points added twice | timeline | M |
| data-consistency-events | 07-ordering-by-key | n | Keyed events routed to partitions; same key stays ordered | row | H |
| data-consistency-events | 08-safe-replay | n | Replay from offset with high-water mark skipping applied events | row | H |
| data-consistency-events | 09-eventual-consistency | n | Write visible on primary, read model catches up after delay | timeline | M |
| data-consistency-events | 10-saga-compensation | n | Saga steps run forward, failure triggers compensations backward | pipeline | H |
| data-consistency-events | 11-reconciliation | n | Compare source rows with projection; missing and extra rows fixed | grid | M |
| data-consistency-events | 12-cdc-vs-outbox | n | WAL change stream through replication slot versus outbox table | system | L |
| data-consistency-events | 13-schema-evolution | n | Old and new event versions read by old and new consumers | grid | L |
| data-consistency-events | 14-monitoring-consistency | n | none | none | none |
| data-consistency-events | 15-design-review | n | Enrollment, payment, certificate flow with outbox and inbox | system | M |
| go-cloud-native | 01-routing-middleware | n | Request passing through nested middleware onion and back | pipeline | M |
| go-cloud-native | 02-rate-limiting | n | Token bucket refilling, requests consume tokens, excess refused | row | H |
| go-cloud-native | 03-validation-problem-details | n | none | none | none |
| go-cloud-native | 04-consistent-hashing | n | Keys on hash ring; adding instance moves only its arc | other:ring | H |
| go-cloud-native | 05-health-circuit-breaking | n | Breaker closed, open, half-open transitions on failure runs | state | H |
| go-cloud-native | 06-cache-singleflight | n | Concurrent misses collapse into one load via single-flight | system | H |
| go-cloud-native | 07-graceful-shutdown | n | SIGTERM, readiness off, drain in-flight, exit within grace period | timeline | H |
| go-cloud-native | 08-slog-metrics | n | Request latencies fall into histogram buckets, quantile estimated | grid | M |
| kotlin-mobile-architecture | 01-udf-reducers | n | Action goes through reducer to new state back to UI | pipeline | M |
| kotlin-mobile-architecture | 02-screen-state-machines | n | Loading, content, error, empty transitions with request numbers | state | H |
| kotlin-mobile-architecture | 03-one-off-events | n | Pending message in state survives rotation, acked by id | row | M |
| kotlin-mobile-architecture | 04-repository-cache-policies | n | Cache-first versus stale-while-revalidate versus network-first reads | system | M |
| kotlin-mobile-architecture | 05-paging-cursors | n | Cursor pages loaded as list grows, prefetch distance triggers load | row | H |
| kotlin-mobile-architecture | 06-optimistic-rollback | n | Pending change applied locally, server rejects, rollback | timeline | H |
| kotlin-mobile-architecture | 07-dependency-inversion | n | none | none | none |
| kotlin-mobile-architecture | 08-viewmodel-tests | n | Virtual clock advancing; delayed coroutine fires at boundary | timeline | M |
| kotlin-mobile-architecture | 09-feature-flags | n | User hash bucket against rollout percentage and kill switch | row | L |
| nextjs-rendering-caching | 01-rendering-models | n | Static, ISR, dynamic: when HTML is built relative to request | timeline | H |
| nextjs-rendering-caching | 02-server-client-components | n | Component tree with server/client boundary and JS shipped | tree | H |
| nextjs-rendering-caching | 03-hydration | n | Server HTML meets client render; mismatch text differs | timeline | M |
| nextjs-rendering-caching | 04-safe-cache-keys | n | Request inputs mapped to cache key; missing input shares entry | grid | M |
| nextjs-rendering-caching | 05-stale-page-or-data-leak | n | Learner A page cached, served to learner B | system | H |
| nextjs-rendering-caching | 06-ttl-swr | n | Entry fresh, stale-served while revalidating, then replaced | timeline | H |
| nextjs-rendering-caching | 07-revalidate-tags | n | Edit invalidates tag, entries carrying tag are dropped | grid | M |
| nextjs-rendering-caching | 08-page-not-updating | n | none | none | none |
| nextjs-rendering-caching | 09-personal-data | n | none | none | none |
| nextjs-rendering-caching | 10-dynamic-routes | n | URL segments matched to route folders and params | tree | L |
| nextjs-rendering-caching | 11-streaming-suspense | n | Shell sent first, Suspense fallback replaced as slow part streams | timeline | H |
| nextjs-rendering-caching | 12-debugging-cache | n | Request passing browser, CDN, server, data layer cache layers | system | M |
| observability-opentelemetry | 01-logs-metrics-traces | n | none | none | none |
| observability-opentelemetry | 02-structured-logs | n | none | none | none |
| observability-opentelemetry | 03-trace-context | n | traceparent header copied and parent-id replaced per hop | system | M |
| observability-opentelemetry | 04-async-context | n | Trace id lost crossing queue, context in message restores it | system | H |
| observability-opentelemetry | 05-find-missing-800ms | n | Trace waterfall with a gap; self time versus child time | timeline | H |
| observability-opentelemetry | 06-span-design | n | none | none | none |
| observability-opentelemetry | 07-histograms-percentiles | n | Cumulative buckets fill; p95 located by interpolation | grid | H |
| observability-opentelemetry | 08-cardinality | n | Label values multiply into series count | grid | M |
| observability-opentelemetry | 09-spot-user-id-label | n | none | none | none |
| observability-opentelemetry | 10-slos | n | Good over valid events draining the error budget | timeline | M |
| observability-opentelemetry | 11-burn-rate-alerts | n | Long and short windows sliding; alert fires when both exceed | timeline | H |
| observability-opentelemetry | 12-noisy-alert | n | none | none | none |
| python-data-pipelines | 01-incremental-watermarks | n | Watermark advances with overlap window, late row recaptured | timeline | H |
| python-data-pipelines | 02-idempotent-loads | n | Rerun upserts same keys, row count stays the same | grid | M |
| python-data-pipelines | 03-schema-drift | n | none | none | none |
| python-data-pipelines | 04-star-schema | n | Fact table rows linked by surrogate keys to dimensions | grid | M |
| python-data-pipelines | 05-scd-type-2 | n | Dimension row closed and new version opened with validity ranges | grid | H |
| python-data-pipelines | 06-dedup-events | n | Duplicate event ids collapse to one row across files | grid | M |
| python-data-pipelines | 07-data-quality-checks | n | none | none | none |
| python-data-pipelines | 08-partition-backfills | n | Backfill walks date partitions, each run overwrites its own | row | M |
| python-data-pipelines | 09-orchestration-dags | n | DAG tasks run, one fails, trigger rules decide downstream | state | H |
| redis-patterns | 01-redis-data-structures | n | none | none | none |
| redis-patterns | 02-cache-aside | n | Read hit, miss, load from DB, store with TTL | system | M |
| redis-patterns | 03-sessions-ttl | n | Session TTL counting down, use extends it, absolute cap | timeline | M |
| redis-patterns | 04-cache-drift | n | Two writers race; older value written last stays in cache | timeline | H |
| redis-patterns | 05-rate-limiter | n | Fixed window allows 2x limit at boundary; sliding window does not | timeline | H |
| redis-patterns | 06-source-of-truth | n | none | none | none |
| redis-patterns | 07-leaderboard-sorted-sets | n | Score updates reorder sorted set; top N and rank read | row | H |
| redis-patterns | 08-versioned-scores | n | Events apply, duplicate and stale versions rejected | row | M |
| redis-patterns | 09-rebuild-leaderboard | n | Build temp key, catch up from watermark, RENAME swap | timeline | M |
| redis-patterns | 10-duplicate-out-of-order-events | n | Late event overwrites newer score on the leaderboard | timeline | M |
| redis-patterns | 11-stampede-hot-keys | n | Hot key expires, many requests hit DB at once | system | H |
| redis-patterns | 12-operating-redis | n | Memory full, eviction policy picks which keys to drop | grid | M |
| terraform-infra-as-code | 01-resources-variables-outputs | n | References building a dependency graph, resources created in order | tree | M |
| terraform-infra-as-code | 02-reading-a-plan | n | none | none | none |
| terraform-infra-as-code | 03-remote-state-locking | n | Two applies contend; lock makes the second wait | timeline | H |
| terraform-infra-as-code | 04-modules-clear-inputs | n | none | none | none |
| terraform-infra-as-code | 05-drift-import-moved | n | State, config, reality three-way compare; moved block renames | grid | M |
| terraform-infra-as-code | 06-environments-without-copy-paste | n | none | none | none |


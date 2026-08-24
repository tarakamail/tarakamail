# TarakaMail Modernization Proposals

Research-and-write deliverable from branch `ws/modernization-proposals`, based on the tree at
`72da46c3` ("refactor: consolidate core packages and optional outbound"). Every proposal cites
observed files. Items are sized **Quick win** (hours–days), **Medium** (days–2 weeks),
**Strategic** (multi-week / architectural). Risks noted inline.

Ground rules honored: this document **builds on** the concurrent sibling efforts (toolchain /
lockfile hygiene, camelCase completion, native dynamic-import plugin loading replacing the VM
sandbox) rather than duplicating them. Where those efforts land, the proposals below assume them.

> **Workspace-count correction:** MIGRATING.md still describes "93 members / 11 support libraries",
> but HEAD consolidated the support libraries into `@tarakamail/core` subpath exports
> (`packages/core/package.json` now declares 21 export conditions; former `packages/constants`,
> `packages/tld`, `packages/net-utils`, … directories are gone). Current reality: **85 workspace
> members = 84 publishable + 1 private** (`@tarakamail/test-fixtures`). All numbers below use 84.

---

## Top 10 prioritized recommendations

| # | Recommendation | Size | Why first |
|---|----------------|------|-----------|
| 1 | Stand up GitHub Actions CI (typecheck/test/build matrix, Redis service, pnpm cache) | Quick win | There is no `.github/` at all; every guarantee currently lives only in a human's terminal |
| 2 | Re-enable real type checking: remove `"noCheck": true` from `tsconfig.base.json` | Quick win | `pnpm typecheck` is currently a semantic no-op across all 84 publishable packages — CI built today would green-light anything |
| 3 | Changesets with lockstep versioning + publish orchestration for the 84-package release train (incl. pushing `refs/notes/haraka-upstream`, npm provenance) | Medium | Publishing is imminent-shaped: versions are frozen upstream snapshots, no changelog machinery, provenance ref exists locally only |
| 4 | Repo-wide Biome (promote `apps/docs/biome.json` to root, override React domain per-glob) | Quick win | One config, one binary, formats+lints+organizes imports across 85 members; removes the last excuse for style churn in PRs |
| 5 | Typed plugin contracts: `@tarakamail/core/plugin-api` subpath + `definePlugin()` factory with injected `{ server, config, logger }` context | Strategic | Post-VM, the plugin surface *is* the product; stringly-typed snake_case hook ids are the largest ongoing correctness risk |
| 6 | Dual-mode async hooks (promise-returning handlers auto-awaited; `AbortSignal` plumbed to timeouts) while keeping the callback boundary | Medium | Removes the biggest plugin-author footgun (forgetting `next()`) without breaking 79 built-ins or ecosystem compat |
| 7 | Config schema validation (valibot) co-located with `packages/*/config` defaults + generated reference docs feeding `apps/docs` | Medium | Config is the primary user interface (ini/json/yaml/js/value/list/data/binary today) and fails silently on typos |
| 8 | E2E SMTP conformance suite + coverage gates + property-based fuzzing of parser surfaces | Medium | The behavioral baseline is inherited Haraka tests; conformance + fuzz protect the parser during strictness/async refactors |
| 9 | Native-module retirement: `plugins/graph`'s `sqlite3` → `node:sqlite`; `plugins/syslog` pure-JS RFC 5424 transport option | Medium | Two of the few native builds (`pnpm-workspace.yaml` `allowBuilds`) become pure JS; kills glibc/musl prebuilt drift |
| 10 | Benchmark harness (`tools/bench`) + nightly perf-regression workflow (connect/MAIL/DATA throughput, queue drain, RSS) | Medium | No perf signal exists; needed before async-hooks and strictness work can be judged non-regressing |

---

## 1. CI/CD — GitHub Actions pipeline

**Observed:** there is **no `.github/` directory** anywhere in the repo (verified via `ls -a`).
All quality gates are manual root scripts (`package.json`): `check:imports` (`tools/check-imports.mjs`),
recursive `typecheck` (`pnpm -r --if-present typecheck`), `test` (root `vitest.config.ts`),
`build` (unbuild + `tools/rewrite-declarations.mjs`), and `check` chaining all four. Note the
`check` script intentionally runs `check:imports` twice — before *and* after build, because
`tools/check-imports.mjs` validates emitted `.js`/`.d.ts` extension rules too (per
MIGRATING.md §Live types). Keep that, but comment it so nobody "fixes" it.

**Proposal — `.github/workflows/ci.yml`:**

```yaml
name: ci
on:
  pull_request:
  push: { branches: [main] }
concurrency:
  group: ci-${{ github.ref }}
  cancel-in-progress: true

jobs:
  quality:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v5        # full depth: tests inspect git history/provenance notes
        with: { fetch-depth: 0 }
      - uses: pnpm/action-setup@v4       # reads packageManager: pnpm@11.15.1
      - uses: actions/setup-node@v4
        with: { node-version: 26, cache: pnpm }
      - run: pnpm install --frozen-lockfile
      - run: pnpm biome check .          # after rec #4 lands
      - run: pnpm check:imports
      - run: pnpm -r typecheck           # meaningful only after rec #2
      - run: pnpm build
      - run: pnpm check:imports          # post-build emission rules

  test:
    strategy:
      fail-fast: false
      matrix:
        node: [22, 24, 26]               # engines >=22; .node-version pins 26.4.0
    runs-on: ubuntu-latest
    services:
      redis:
        image: redis:7-alpine
        ports: ['6379:6379']
        options: >-
          --health-cmd "redis-cli ping" --health-interval 5s
          --health-timeout 3s --health-retries 10
    env:
      REDIS_HOST: 127.0.0.1
    steps:
      - uses: actions/checkout@v5
      - uses: pnpm/action-setup@v4
      - uses: actions/setup-node@v4
        with: { node-version: ${{ matrix.node }}, cache: pnpm }
      - run: pnpm install --frozen-lockfile
      - run: pnpm test                   # vitest projects per workspace (vitest.config.ts)
```

Details that matter:

- **Caching:** `actions/setup-node` with `cache: pnpm` caches the pnpm store (~`~/.pnpm/store`);
  the repo already runs with a root-local `.pnpm-store` (gitignored) — pin
  `store-dir` in `.npmrc` if you want the CI cache key stable across runner images.
  Add a secondary `cache` for Vitest if you later enable coverage (`.vitest-cache`).
- **Redis-backed suites** (`plugins/redis`, greylist, known-senders, recipient-routes, karma,
  limit, watch — per MIGRATING.md) get the service container; they already isolate keys in
  dedicated DBs and clean up between cases, so parallel projects are safe.
- **Explicitly out of the default matrix:** `@tarakamail/plugin-ldap`'s `test:integration`
  (expects LDAP on `127.0.0.1:3389`, MIGRATING.md documents it as honestly-separate). Add an
  optional scheduled job with an LDAP service container rather than faking a pass.
- **Network-binding suites** (DNS/UDP/SMTP/TLS per MIGRATING.md) are fine on ubuntu runners;
  do not try to shrink them.
- Add `.github/workflows/docs.yml`: build `apps/docs` (vite build + tsc) and deploy to
  Cloudflare via the existing `deploy` script/wrangler config on main pushes.
- **Size:** Quick win (one day including Redis flake-shakedown). **Risk:** some suites may be
  timing-sensitive on 2-core runners; mitigate with `maxWorkers: '50%'` (already set in
  `vitest.config.ts`) and retry-on-flaky triage labels, not blanket `continue-on-error`.

## 2. Release engineering for ~84 publishable packages

**Observed:**

- All internal edges are `workspace:^` and `pnpm pack` rewrites them (MIGRATING.md §Support
  dependency mapping; verified in `plugins/redis/package.json`, `packages/core/package.json`).
- Versions are frozen snapshots: platform packages at `3.3.2` (inherited Haraka version),
  plugins at their upstream versions (`@tarakamail/plugin-redis` 2.1.0, …). No changelog files
  exist anywhere (removed deliberately at migration, MIGRATING.md §Repository metadata).
- Provenance: rewritten histories are anchored by the note ref `refs/notes/haraka-upstream`
  recording upstream URL/commit/branch/destination per imported tip (MIGRATING.md §Upstream
  provenance). Verified present locally: `git for-each-ref` shows
  `refs/notes/haraka-upstream` plus backup `refs/haraka-import/*` refs. **They exist only on
  this machine until pushed.**
- Publication blockers: `plugins/graph` is `UNLICENSED`/publication-blocked; `plugins/wildduck`
  is EUPL-1.1+. MIGRATING.md's verification ledger lists "coordinated-release clean-consumer
  install across all publishable workspaces" as an open follow-up.

**Versioning strategy comparison:**

| Strategy | Fit here |
|---|---|
| **Fixed/lockstep (recommended initially)** | Matches the migration's stated model ("a normal release publishes all internal versions as a set", MIGRATING.md). One number to reason about, trivially reproducible coordinated releases, and the tarball-set consumer problem disappears. Cost: patch bumps ripple to 84 packages; acceptable while the monorepo is young and moving fast. |
| Independent (changesets per package) | Correct long-term for plugins with independent cadence, but premature: cross-package churn is near-100% right now, and independent mode makes the "clean consumer installs all 84" verification much harder to reproduce. |
| Naive (script rewrites all versions, like the migration itself did) | Zero new tooling but no changelogs, no PR-level intent capture, no semver discipline — unacceptable once external users exist. |

**Tooling: changesets.**

- Root `@changesets/cli`; generate `.changeset/config.json` `fixed` group(s) from the workspace
  via a small `tools/gen-changesets-config.mjs` (single source of truth = manifests, so the
  consolidation commit doesn't strand a hardcoded list). Start with **one fixed group of all 84**
  publishable names; split plugins into a second fixed group later only if cadence diverges.
- Changesets also yields the release-notes feed for `apps/docs` and the deprecation ledger (§13).

**Publish orchestration:**

- `pnpm -r publish --access public` walks in topological order; with `workspace:^` rewriting
  this yields the required order (`@tarakamail/config` → `core` → `outbound` → `tarakamail` →
  plugins). `packages/tarakamail` needs its executable bit restored post-build
  (`tools/make-executable.mjs`) before packing — bake that into its `prepack`.
- Exclude `graph` (license-blocked) and `test-fixtures` (private) via `private: true` /
  changesets `ignore`.
- Before each release train: run the **coordinated-release clean-consumer job** — pack all
  tarballs into a temp dir, `npm install` a scratch project against them (overrides resolved to
  local tarballs), boot the server, SMTP round-trip. This closes the open ledger item and fits
  naturally as a reusable workflow called by the release job.
- **Provenance ref:** the release workflow must run
  `git push origin refs/notes/haraka-upstream` (and decide once, explicitly, whether
  `refs/haraka-import/*` backup refs ship too). Until then the history rewrite's upstream
  anchors are unrecoverable if the local clone dies. Also record note-ref pushes in the release
  checklist inside MIGRATING.md.
- **npm provenance/attestations:** run publishes from GitHub Actions with
  `permissions: { id-token: write }` and `pnpm publish --provenance --access public`
  (OIDC-signed provenance). If you prefer npm for publishing, `npm publish --provenance
  --attestations` adds sigstore attestations on top; either way, tag the workflow runner as
  the only publish origin and use a fine-grained automation token/NPM trusted publishing.

**Size:** Medium (tool wiring 1–2 days; the clean-consumer workflow is the bulk).
**Risks:** lockstep majors force every plugin to re-release on a core break — acceptable now,
document an escape hatch (split groups) for later; provenance requires the npm account to have
trusted publishing enabled before the first public release, else attestations silently degrade.

## 3. TypeScript strictness roadmap

**Observed (`tsconfig.base.json`, inherited unchanged by every `packages/*` and `plugins/*`
tsconfig — verified no per-package overrides):**

```jsonc
"strict": false,
"noImplicitAny": false,
"noCheck": true        // ← headline finding
```

- **`noCheck: true` means the recursive `typecheck` script performs no semantic checking** —
  only syntax/parse diagnostics — across all 85 members. Only `apps/docs/tsconfig.json` opts
  into `strict: true` (it doesn't extend the base). This is the single highest-leverage fix in
  this document: every other proposal assumes `tsc` tells the truth.
- `moduleResolution: "Bundler"` + `customConditions: ["@tarakamail/source"]` mean dev/test run
  on raw TS sources; declarations come from the separate `tsc -p tsconfig.build.json` pass
  (MIGRATING.md §Live types), so strictness gains flow directly into published `.d.ts` quality.
- Type volume hotspots (measured): `packages/core/src/connection.ts` 1913 lines,
  `packages/outbound/src/hmail.ts` 1557, `server.ts` 914, `plugins.ts` 735, `logger.ts` 336.
  Plugins average a few hundred lines. MIGRATING.md already documents TS4094 declaration-emit
  pain from anonymous classes with private fields — expect more of that under stricter flags.

**Staged roadmap (each stage is a merge-train of per-package PRs, tracked in a checklist file):**

| Stage | Flags | Scope | Effort | Notes |
|---|---|---|---|---|
| 0 | delete `noCheck`, keep `strict:false` | base | **Quick win**, hours | First honest baseline; budget a day to burn down whatever surfaces. If `noCheck` was a TS 7 perf workaround, move it to a dedicated `tsconfig.nocheck.json` instead of deleting outright. |
| 1 | `strict` (implies `strictNullChecks`, `noImplicitThis`, `useUnknownInCatchVariables`) | base; fix `packages/*` first (config, logger, address, message, stream are self-contained), then core/outbound, then 80 plugins | **Medium**, ~1.5–2 wk | Biggest cost is annotating the mutable compatibility objects (`api`, default exports) and hook callbacks. Use targeted `any` at facades per the established MIGRATING.md recipe rather than redesigns. |
| 2 | `noImplicitOverride`, `noImplicitReturns`, `noFallthroughCasesInSwitch`, `allowUnreachableCode:false` | base | **Quick win**, ~2 days | Cheap after stage 1; catches hook-priority/state-machine bugs in connection.ts. |
| 3 | `noUncheckedIndexedAccess` | base | **Strategic**, ~2–3 wk | Heavy churn exactly in the risky places: address/envelope parsing (`src/address`), line buffering (`line-socket.ts`), `qfile.ts`, header splitting, `logger.levels[key]` lookups. High bug-finding yield; schedule alongside fuzzing (§10). |
| 4 | `exactOptionalPropertyTypes` | opt-in profile only (new modules + `state/results.ts`), repo-wide only after plugin-API freeze | **Strategic**, weeks, diminishing returns | Collides with wire-data shapes and `undefined`-means-absent patterns throughout Haraka-inherited code; do not force it. |

Also worth adding in stage 2: a CI step that builds declarations for every package
(`pnpm -r exec tsc -p tsconfig.build.json`) — today that happens inside `build` anyway, but
making it a distinct, cached job isolates d.ts regressions (the TS4094 class) from runtime ones.

**Risk:** enabling `strict` will produce hundreds of errors whose fixes touch hook plumbing;
pair stage 1 with the conformance suite (§8) landing *first* so behavior is pinned.

## 4. Lint/format unification

**Observed:** Biome exists only in `apps/docs` (`biome.json`, schema 2.2.0; `@biomejs/biome
^2.5.3`; `lint`/`format` scripts; recommended rules + react domain + organize-imports assist).
No ESLint/Prettier configs anywhere — but a stray legacy marker survives:
`/* eslint prefer-const: 0 */` in `packages/config/src/index.ts:36`.

**Proposal:** adopt **Biome repo-wide**.

- Move `apps/docs/biome.json` semantics to a root `biome.json`; keep
  `vcs.useIgnoreFile: true` (dist/, node_modules, `.source` already excluded). Scope the react
  domain and JSX-aware settings to `apps/docs/**` via `overrides`.
- Root scripts: `lint` (`biome check .`), `format` (`biome format --write .`). Wire `biome
  check` into the CI quality job and a pre-commit hook (**lefthook** — single Go binary,
  no runtime deps) running Biome on staged files + `node tools/sync-plugin-registry.mjs --check`.
- Enable `assist.actions.source.organizeImports` repo-wide; the codebase's import style
  (mixed default-import aliases like `import fsModule from 'node:fs'`) normalizes cleanly.
- Delete the stale eslint comment in `packages/config/src/index.ts`.

Why Biome over ESLint(+Prettier): 85 packages of mostly-small TS files favor a single fast
binary; ESLint's value-add (type-aware rules) is redundant while `tsc` strictness (§3) is
maturing, and Prettier would just duplicate formatting. Revisit type-aware lint only for
`packages/core` if specific bug classes escape.

**Size:** Quick win (half a day + one noisy formatting commit). **Risk:** the big initial
formatting commit touches nearly every file — land it isolated, immediately after the sibling
branches' pending work merges, to minimize their rebase pain; coordinate explicitly.

## 5. Plugin system evolution (post-VM)

**Observed today** (`packages/core/src/plugins.ts`):

- Plugins are plain objects/classes copied onto a manager-constructed `Plugin` instance:
  builtin modules are `Object.assign(plugin, loaded)` (plugins.ts:420-424); the legacy CJS VM
  path (`_compile`, sandbox with `process`, `require`, `server` globals — plugins.ts:221-256)
  is being removed by a sibling branch; treat everything below as post-VM design.
- Hook discovery is stringly-typed: regex `/^hook([A-Z]\w*)\b/` over method names
  (plugins.ts:441-446) then `snakeCaseHook()` conversion (plugins.ts:26-27), so
  `advertiseStarttls` registers under `capabilities`… er, under its snake-cased id
  (`advertise_starttls`); ids remain the compatibility API (`plugins/plugin-map.json`).
- Authoring shape (e.g. `plugins/tls/src/index.ts`): named exports `register`, `shutdown`,
  `hookXxx(next, connection)`; `this` bound to the plugin instance; `inherits()` copies parent
  methods (plugins.ts:163-174); priorities clamped to ±100 (plugins.ts:140-143); per-hook
  timeout from `<name>.timeout` / `plugin_timeout`, default 30 s (plugins.ts:283-296).

**Evaluation of authoring APIs:**

| Option | Pros | Cons |
|---|---|---|
| A. Plain object + `hookXxx` (current) | Zero-migration; ecosystem-compatible; trivial loading | Implicit `this`; typo in a method name silently registers nothing (regex miss); accidental hook registration by naming coincidence; no types on `(next, connection, params)` |
| B. Class extending exported `Plugin` base | Natural inheritance replaces `inherits()` copying; typed method overrides | Keeps `this`-coupling; forces OOP onto simple filters; bigger rewrite for 79 built-ins; classes complicate the mutable-default-export compat story |
| C. Factory receiving injected context `{ server, config, logger, environment, constants }` | Explicit dependencies (no manager reach-through); trivially unit-testable; the injection seam is where future permission-scoping attaches (§ below); plays perfectly with the sibling branch's native dynamic-import + context-injection loader | Most disruptive as a *replacement*; needs a compat shim for A |

**Recommendation: keep A as the canonical compat surface; add C as an opt-in authored form.**
A plugin may export either a default/named object of `hookXxx` members (today) *or* a named
`create(context)` factory returning such an object. Core treats both identically after the
factory resolves. Reject B explicitly — the class buys nothing that `create()` + typed helpers
don't, and costs migration.

Concretely:

1. New core subpath `@tarakamail/core/plugin-api` (types-only re-export; extract to a
   standalone types package later if external authors want a lighter dependency):
   - `HookId` union of all snake_case ids (generated from `plugins/plugin-map.json` +
     core's known hooks via `tools/sync-plugin-registry.mjs` extension — that tool already
     owns registry truth);
   - typed signature map `interface HookSignatures { connect: HookFn<{ connection: Connection }>; … }`;
   - `Next` callback type, `HookResult` union over the constants (`cont/ok/deny/denysoft/
     denydisconnect/denysoftdisconnect/disconnect` from `@tarakamail/core/constants`);
   - `definePlugin<S extends HookSignatures>(definition): Definition` helper giving inference
     for both object and factory forms.
2. Registration keeps working off method names, but `definePlugin` users get compile-time
   checking that every handler corresponds to a real hook id — closing the typo hole without
   changing runtime behavior.
3. Ship an updated `haraka-plugin-template` equivalent scaffold exercising `create()` +
   typed hooks, referenced from docs (§11).

**Permission/isolation options now that the VM is gone.** Be honest in docs: the old sandbox
was never a security boundary — its own globals included `process` and unrestricted
`require` (plugins.ts:226-241). Post-VM options:

- **Advisory manifest permissions (do first, Quick win):** optional
  `"tarakamail": { "permissions": ["net:dns", "fs:read:/etc", "subprocess"] }` in plugin
  package.json; at load time core logs/audits declared-vs-known capabilities. Documentation
  and supply-chain signal, not enforcement.
- **Import allow-lists (Medium, real teeth):** a `module.register()` customization hook scoped
  to plugin specifiers whose *static* imports are resolved against the allow-list; dynamic
  `import()` is blocked in the resolve hook too. Bypassable only by deliberate evasion
  (`Function('return import')(...)`) — acceptable as policy enforcement among semi-trusted
  first-party plugins; say so in the threat model.
- **`worker_threads` per plugin (recommend against as a default):** structured-clone boundaries
  break the entire sync-callback model (§6) — `connection`, `transaction`, and `notes` are
  shared mutable objects by design; per-call serialization would dominate CPU and change deny
  semantics. CPU-bound third-party integrations already externalize correctly via subprocesses
  (spamassassin, clamd, dcc, rspamd, milter patterns). At most, offer an optional pooled-worker
  utility for pure-function plugins later.

**Size:** plugin-api + definePlugin **Strategic** (2–3 wk incl. migrating a representative
subset and docs); advisory permissions **Quick win**; loader-based allow-list **Medium**.

## 6. Async model

**Observed:** the agreed boundary is async-at-startup, sync-after-preload (MIGRATING.md
§Behavioral deviations). Hooks execute synchronously via
`item[0][item[1]].call(item[0], callback, object, params)` (plugins.ts:567) with per-hook
timeout armed through the injected scheduler (plugins.ts:547-553), double-callback detection
(plugins.ts:508-514), deny-chain save/restore (`savedHooksToRun`, plugins.ts:465-468,
640-661), and a re-entrancy guard that throws `'We are already running hooks!'`
(plugins.ts:461-463). Connection teardown responds `421 timeout` on socket idle
(`connection.ts:198-210`).

**Costs/benefits of going fully async:**

- Benefits: `await dnsLookup(...)` instead of manual continuation bookkeeping; the #1 plugin
  bug class ("forgot to call next") disappears structurally; cancellation composes via
  `AbortSignal`; cleaner interop with modern DNS/DB clients.
- Costs: rewriting 79 built-ins + breaking every ecosystem plugin; redesigning the deny chain
  (the `savedHooksToRun` dance assumes synchronous stack unwinding); ordering guarantees need
  respecification; measurable win is small because the hot path is already non-blocking.

**Recommendation: keep the callback boundary; make promises a supported dialect (dual-mode).**
If a handler returns a thenable, core awaits it: resolve → treated as `next(cont)`, rejection →
error path (`callback()` with logged failure); a returned `constants.deny*` value maps to
`next(retval, msg)`. This is ~40 lines in `runNextHook`, non-breaking, and lets new plugins
(§5 `definePlugin`) declare async handlers safely. Then:

- **Cancellation:** mint one `AbortController` per connection (aborted on socket close/timeout)
  and one per transaction; hand `signal` into the hook invocation context and arm the existing
  per-hook timeout through it (the injected `manager.scheduler` already abstracts timers —
  plugins.ts:494-497, 548). Plugins doing I/O pass the signal onward. This converts today's
  "timeout fires and result ignored" (timed-out callbacks are swallowed via
  `cancelled`/`timedOut` flags, plugins.ts:489-552) into prompt resource cleanup.
- Keep `isRequiredHook` semantics (`reset_transaction`, `disconnect`, `log`) untouched — they
  are load-bearing for disconnect-time cleanup.

**Size:** Medium (1 wk incl. tests for deny-chain interaction with awaited hooks).
**Risk:** dual-mode doubles test matrix; mitigate by converting a handful of built-ins
(dns-list, spf, fcrdns — DNS-heavy) as canaries and adding them to the benchmark harness (§10)
to prove parity.

## 7. Observability

**Observed:** `packages/core/src/logger.ts` implements levels DATA→EMERG (logger.ts:44-55),
formats DEFAULT/LOGFMT/JSON (logger.ts:63-67), timestamps toggle, TTY colorization, deferred
buffering until plugins load with flush via `dumpLogs()` (logger.ts:119-159), and routing of
every line through the `log` plugin hook (so `plugins/syslog`, `log-reader`, elasticsearch act
as sinks). Structured-ish metadata (level/uuid/origin/message) is assembled in `logIfLevel`
(logger.ts:236-292); JSON/LOGFMT spread object args into the payload. The results store
(`packages/core/src/state/results.ts`, exposed via `./results` subpath) is already a per-
connection/per-transaction structured metrics substrate that plugins write to.

**Proposals:**

1. **Structured logging hardening (Quick win):** enrich the JSON format with `ts`, `pid`,
   `hostname`, and a stable schema doc; today `timestamps` prepend to the *message* only
   (logger.ts:165-173) and JSON lines carry no timestamp at all — a real gap for ingestion.
   Keep DEFAULT/LOGFMT byte-compat; version the schema (`v: 1`).
2. **Metrics (Medium):** formalize a tiny metrics interface (counter/histogram/gauge) in core,
   defaulting to no-op; instrument the obvious counters: connections, messages, bytes,
   hook-execution duration per plugin×hook (wrap `runNextHook`), queue depth
   (`deliveryQueue.length()` already surfaced in outbound `queue.ts:121`),
   temp-fail/backoff events. Ship `@tarakamail/plugin-prometheus` exposing `/metrics` on the
   HTTP listener that `packages/core/config/http.ini` already anticipates. The results store
   remains the per-message domain view; the metrics bus is the aggregate view — don't conflate.
3. **Tracing / OpenTelemetry (Strategic, opt-in):** feasible without core changes: a
   `@tarakamail/plugin-otel` consuming the `log` hook plus a small core seam (span-start/span-end
   around hook execution and around outbound delivery attempts in `hmail.ts`) gives
   span-per-connection, span-per-hook(plugin attr), span-per-DeliveryAttempt with
   `temp_fail_intervals` backoff visible. Auto-instrumentations cover net/http/ioredis once the
   SDK is registered. Weigh SDK cold-start/startup weight; keep it strictly opt-in and absent
   from core dependencies. Propagate `X-Tarakamail-Trace-Id` (or reuse message-id) outbound for
   cross-system correlation.

**Risks:** the `log` hook is synchronous and per-line — high-volume JSON logging through plugin
sinks is a throughput ceiling; benchmark (§10) before promising OTLP export in-process, and
prefer batched exporters with a dedicated queue.

## 8. Configuration

**Observed** (`packages/config`): layered `defaults dir` + `overridesDir` with deep merge
guarded against `__proto__`/`constructor` pollution (`src/index.ts:177-192`); types
`ini|value|list|data|hjson|json|js|yaml|binary` (`src/index.ts:108`); readers split per format
(`src/lib/readers/{ini,flat,structured,js,binary}.ts`); deliberate caching (tests must clone —
MIGRATING.md), fs watching with injected scheduler, path-escape guard (`safeResolve`,
`src/index.ts:8-16`); per-module config roots via `moduleConfig(defaultsPath, overridesPath)`
so every plugin gets its own defaults+override pair. Defaults live in-tree:
`packages/core/config/*.ini`, `packages/tarakamail/config/*` (incl. flat files like
`tarpit.timeout`, `host_list`), `plugins/*/config`.

**Proposals:**

1. **Schema validation with valibot (Medium).** Co-locate `*.schema.ts` beside each defaults
   file (`smtp.ini` + `smtp.schema.ts`); valibot over zod: smaller, ESM-first, strong TS7-era
   inference, no zod-specific bundling quirks. Validate on first `get()` per module config and
   once at CLI startup (`tarakamail --check-config`) with fail-fast aggregated errors
   (file, section, key, got/want). Wire-format stays ini — schemas validate parsed structures,
   they don't change them. Roll out to `smtp.ini`, `log.ini`, `outbound.ini`, `tls.ini` first.
2. **Docs generation (Quick win):** `tools/gen-config-docs.mjs` walks `packages/*/config`,
   `plugins/*/config`, parses ini comments (`;` lines are already prose-quality in
   `smtp.ini`) + defaults, emits MDX tables consumed by `apps/docs` (§11). Flat-file configs
   (`host_list`, `tarpit.timeout`) render as one-liners. CI fails if docs are stale.
3. **Secrets handling (Medium):** add `${env:VAR}` interpolation in the structured/ini reader
   and `${file:path}` includes, evaluated at read time; document explicitly that config files
   are not a secret store, TLS keys/dhparams stay path-referenced
   (`.gitignore` already excludes `/config/tls_key.pem`, `dhparams.pem`, `smtp.json`).
   Redact known-secret keys in logger's `sanitize()` (`plugins.ts:615-627` strips only
   `password`/`auth_pass` — extend with a configurable denylist).

**Risks:** validation must never break hot reload (watch-triggered re-reads should log
validation errors, not crash the server); schema drift vs. Haraka-inherited configs needs a
compat mode allowing unknown keys with warnings during 3.x.

## 9. Performance

**Observed:** outbound drains via `deliveryQueue` with exponential backoff
`2 ** (i + 5)` seconds derived from `outbound.temp_fail_intervals`
(`packages/outbound/src/config.ts:65-67`); queue dir from `queue_dir` config
(`queue.ts:418`); cluster/daemonize knobs exist in `smtp.ini` (`nodes=cpus`,
`force_shutdown_timeout`). No benchmark or profiling harness exists anywhere in the repo.

**Proposal — `tools/bench/` harness + nightly workflow (Medium):**

- **Load generator:** custom `smtp-bench.mjs` on `node:net` (autocannon is HTTP-only; external
  SMTP load tools like postal/swaks don't measure end-to-end plugin pipeline the way we need).
  Clustered client processes, pipelining off (realistic), variable message sizes, configurable
  plugin sets via a generated install fixture (reuse `packages/tarakamail` scaffolding).
- **Scenarios (fixed hardware profile, report medians of 5 runs):**
  1. connect+QUIT churn (handshake/hook overhead floor);
  2. MAIL/RCPT/DATA 10 KB through `queue/discard` (pure pipeline ceiling);
  3. same through `queue/smtp_forward` → local sink server;
  4. outbound: inject N messages into the queue dir, measure drain rate + retry behavior;
  5. memory soak: 30 min steady load, RSS + heap-used trajectory, `--heap-prof` snapshot diff.
- **Profiling:** `node --cpu-prof` runs captured as artifacts; flamegraph rendering in the
  nightly summary. Track hook-execution histograms from §7 metrics as the attribution layer.
- **Regression policy:** nightly job posts a summary; failures only on >15% p99 or throughput
  regression vs. the trailing 7-night median (CI runners are noisy; never gate PRs on absolute
  numbers).

**Queue-throughput specifics to profile first:** qfile encode/decode (`qfile.ts`), fs watcher
pressure on large queue dirs, and the temp-fail reschedule loop. **Memory:** watch for the
deferred-log buffer (`logger.deferredLogs`) during startup storms and `client_pool` growth.

**Size:** Medium (harness ~1 wk, scenarios incremental). **Risk:** benchmark code rots; keep it
in-repo next to fixtures and run it nightly so breakage is loud.

## 10. Testing

**Observed:** root `vitest.config.ts` synthesizes one Vitest project per workspace (aliasing
`@tarakamail/source` conditions to raw TS), `isolate: true`, `maxWorkers: '50%'`; shared setup
via `tools/vitest-project-setup.ts` + per-package `test/setup.ts`/`global-setup.ts`; fixtures
in private `@tarakamail/test-fixtures`. No coverage tooling configured anywhere (grep confirms).
Node-runner constraints documented in MIGRATING.md (each test file passed directly; don't
recreate dynamic import-all runners).

**Proposals:**

1. **Coverage (Quick win):** `@vitest/coverage-v8`; enable per-project with a repo-wide
   aggregate report. Set initial floors only on `packages/*` (say 70% lines on
   `config`, `address`, `dsn`, `qfile`) — plugin variance is too wild for global gates. Publish
   the HTML report as a CI artifact; consider `--coverage.thresholds` hard gates only after a
   baseline week.
2. **Mutation testing (Medium):** StrykerJS, but scoped: candidates are pure/fast suites where
   mutants run cheap — `packages/core/src/address` (envelope/cursor parsing), `dsn` mapping,
   `qfile` encode/decode, `config`'s `mergeConfig`/`mergeStruct`, `logger.stringify`. Nightly
   only; score trends, no PR gates initially.
3. **E2E SMTP conformance suite (Medium):** new private workspace `apps/e2e-smtp` driving the
   *built* server binary (`packages/tarakamail/dist/cli.js` — the same artifact npm consumers
   run) over real sockets: scripted RFC 5321 flows plus extensions advertised in
   `capabilities` (STARTTLS via `plugins/tls`, AUTH variants via auth-* family, PIPELINING,
   SIZE, 8BITMIME, DSN, XCLIENT, PROXY protocol path at `connection.ts:225-240`), LMTP via
   `queue/lmtp`, and disconnect/timeout behaviors (idle `421`, PROXY timeout). This pins the
   behavioral baseline that MIGRATING.md calls "preserved test files" — but black-box, on the
   shipped artifact, catching packaging/loader regressions unit tests can't.
4. **Parser fuzzing (Medium):** fast-check property tests in-process (Quick win portion):
   randomized MAIL FROM/RCPT TO parameter strings (RFC 1869 surface exercised at
   `connection.ts:1386/1436`), address parser roundtrips, header folding/unfolding,
   `line-socket` chunk-boundary splits. Plus a nightly long-running loop feeding a corpus of
   hostile inputs (long lines, bare CR/LF, NUL, UTF-8 boundaries, huge params) asserting no
   crash and always-valid responses. Pair with stage-3 strictness (§3) — same code regions.

**Risk:** conformance suite needs port management and TLS cert fixtures; reuse
`test-fixtures` conventions. Fuzzers must run with network stubbed (DNS mocks) to stay hermetic.

## 11. Documentation site content plan (`apps/docs`)

**Observed:** Fumadocs/TanStack Start site deploying to `tarakamail.com` via wrangler custom
domain (`wrangler.jsonc`); content is a single placeholder page
(`content/docs/index.mdx` — "Documentation is coming soon"); Biome already wired; `postinstall`
runs fumadocs-mdx.

**Plan (ordered):**

1. **Getting started** (Quick win): requirements (Node ≥22, fnm, pnpm), `tarakamail` CLI
   install/init flow mirroring `packages/tarakamail` scaffolding, first-server walkthrough with
   `queue/discard` + `swaks`, "from Haraka" migration page linking MIGRATING.md highlights.
2. **Concepts**: server/connection/transaction lifecycle, hook execution model (sync-after-preload,
   priorities, deny chain), results store, config layering (§8).
3. **Plugin authoring** (with §5 deliverables): two forms (object / `create()` factory),
   `definePlugin` typed hooks, testing plugins with `@tarakamail/test-fixtures`, publishing
   under `@tarakamail/plugin-*`, the runtime-ID ↔ package-name mapping table generated from
   `plugins/plugin-map.json` (same source `tools/sync-plugin-registry.mjs` uses).
4. **Configuration reference** (auto-generated, §8 item 2): one page per config file across
   `packages/*/config` + `plugins/*/config` + `packages/tarakamail/config`, tables from ini
   comments/defaults, "Generated from <path>@<commit>" footer, staleness-checked in CI.
5. **Operations**: logging formats (DEFAULT/LOGFMT/JSON), metrics endpoint, clustering
   (`nodes=cpus`), queue management, outbound retries (`temp_fail_intervals`).
6. **Provenance & licenses**: rendered subset of MIGRATING.md's upstream tables; call out the
   EUPL-1.1+ wildduck exception and graph's publication block.

Deploy stays on the existing Cloudflare Workers route; add preview deployments per-PR
(wrangler versions + a comment bot) so docs changes review like code.

**Size:** items 1–2 Medium; 3 rides on §5; 4 Quick win after the generator exists.

## 12. Dependency & supply-chain hygiene

**Observed:** `pnpm-workspace.yaml` already encodes an explicit native-build allowlist
(`allowBuilds`: only esbuild, modern-syslog, sqlite3, redis-memory-server, workerd allowed;
dtrace-provider, ssh2, sharp, etc. denied) — good posture to build on. One pinned patch:
`patches/rollup-plugin-dts@6.4.1.patch` (TS7 compatibility shim). Native runtime deps:
`modern-syslog` in `plugins/syslog`, `sqlite3` in `plugins/graph` (grep-verified — the *only*
sqlite3 consumer). Root pins exact `typescript 7.0.2` while `apps/docs` floats `^6.0.3`
(toolchain-drift territory — siblings; mentioned only where it intersects CI).

**Proposals:**

1. **Renovate over Dependabot (Quick win):** better pnpm/workspace awareness, grouping, and
   `minimumReleaseAge` (stagger e.g. 5–7 days) to ride out compromised-publish windows.
   Config: `config:recommended`, grouped minor/patch, separate major PRs, lockFileMaintenance,
   schedule overnight. Add pnpm-side belt: `minimumReleaseAge` in `pnpm-workspace.yaml`.
2. **Socket.dev GitHub app + OpenSSF Scorecard weekly workflow (Quick win):** Socket catches
   install-script/anomalous-behavior supply-chain attacks that Renovate's age-delay doesn't;
   Scorecard gives a tracked baseline (branch protection, SAST, pinned actions — pin all
   actions by SHA from day one in the §1 workflows).
3. **Native-module policy (Medium):**
   - `sqlite3` → **`node:sqlite`** (built into Node ≥22.5, stable-enough on the 22/24/26 lines
     we target): confined to license-blocked `plugins/graph`, i.e. replace *before* it ever
     publishes; removes the heaviest native compile and its prebuilt matrix.
   - `modern-syslog` → keep as optional acceleration; add a pure-JS RFC 5424 transport
     (`node:dgram` UDP / `node:net` RFC 6587 framing) as default with native only for
     `/dev/log` datagram on Linux. Goal: zero mandatory native builds for the common install.
   - Policy text: new native dependencies require an RFC note in MIGRATING.md + explicit
     `allowBuilds` entry + musl/glibc CI job (add one Alpine smoke-test job to §1's matrix when
     any native dep ships).
4. Drop `patches/rollup-plugin-dts@6.4.1.patch` as soon as an unbuild/rollup-plugin-dts
   release ships the TS7-safe import upstream (Renovate will surface it; the patch pins the
   version meanwhile — note that in the patch filename or a comment in `pnpm-workspace.yaml`).

**Risk:** Renovate across 85 manifests creates PR floods; tune with grouped updates and
`rangeStrategy: update-lockfile` for internals. Socket can be noisy for the first month.

## 13. Deprecation policy & semver discipline for the plugin ecosystem

**Observed foundations:**

- Runtime IDs are frozen compatibility API (`plugins/plugin-map.json`; MIGRATING.md §Plugin
  mapping) with directory/package names flattened — the ID/name split is already documented.
- A rename/redirect mechanism already exists in code: `plugins.deprecated` map warns and
  loads the replacement (`packages/core/src/plugins.ts:363-395`), covering legacy Haraka names
  → TarakaMail equivalents.
- Changelogs were deliberately removed per-package at migration; release narrative is
  monorepo-scoped (§2 fills this gap with changesets).

**Proposal — write it down as DEPENDENCIES.md / DEPRECATIONS.md + enforce mechanically:**

1. **Public API surface (explicitly enumerated):** hook IDs and their signatures (§5 types),
   return-value constants, `connection`/`transaction`/`results`/`notes` shapes, config file
   names + keys (§8 schemas make drift visible), CLI flags, `@tarakamail/core` subpath exports.
   Everything else is internal; mark internal modules with `@internal` and strip from d.ts
   docs.
2. **Semver rules:** platform packages (`@tarakamail/config|core|outbound`, `tarakamail`)
   bump majors for hook-signature/context changes; plugins track their own majors for
   behavior changes. Lockstep group (§2) keeps the trains together; changesets enforce that a
   `major` changeset carries a migration note (custom changeset condition or CI lint on the
   changeset file).
3. **Deprecation lifecycle:** deprecations land in minors via the existing `deprecated` map
   pattern (warn-once per process at load), mirrored in DEPRECATIONS.md with
   introduced/removal versions; removal only in majors; `npm deprecate` on the published
   package in the same release run. Ecosystem-facing renames (package names) additionally emit
   a console notice pointing at the mapping table.
4. **Support window:** latest major receives fixes; previous major gets critical/security
   fixes for 12 months; document it. Given the Haraka lineage, state clearly which Haraka
   behaviors are *intentionally* incompatible (async preload boundary, ESM-only) so ecosystem
   authors stop expecting silent parity.

**Size:** Quick win for the policy doc + changesets enforcement glue; the rest is ongoing
discipline.

---

### Appendix: surprising findings worth attention

1. **`"noCheck": true` in `tsconfig.base.json`** — the recursive `typecheck` script reports
   syntax errors only, everywhere outside `apps/docs`. Highest-leverage one-line fix in §3.
2. **`MIGRATING.md` lags HEAD** (72da46c3): still describes 93 members / 11 support libraries /
   Redis as a core runtime dependency / the VM loader as current — all superseded by the
   consolidation (21-export `@tarakamail/core`, standalone `@tarakamail/outbound` without a
   redis dep, 85 members). Update it when the sibling branches land.
3. **`refs/notes/haraka-upstream` (+ `refs/haraka-import/*`) exist only on the local machine**
   — a single disk failure loses the upstream anchors of every rewritten history (§2).
4. **The root `check` script runs `check:imports` twice** — intentional (validates emitted
   output post-build) but undocumented; add a comment before someone "fixes" it.
5. **The only `sqlite3` consumer is the publication-blocked, UNLICENSED `plugins/graph`** —
   the native-module problem largely solves itself if graph stays blocked (or moves to
   `node:sqlite` before unblocking).
6. **Logger JSON format emits no timestamp field** (only optional message-prefix mode), which
   quietly blocks any serious log-ingestion story despite three formats existing (§7).
7. **`sanitize()` redacts only `password`/`auth_pass`** (`plugins.ts:615-627`) — easy leak
   surface as more plugins pass richer objects through hook messages (§8.3).

# TarakaMail monorepo migration

This is the living migration record for the TypeScript 7, pure-ESM pnpm monorepo. Update it after every future package or plugin migration. It records decisions that are easy to lose once the CommonJS sources and standalone upstream repositories are no longer nearby.

## Baseline and scope

The migration started from TarakaMail/Haraka 3.3.2. The checkout had no `node_modules`, npm lockfile, or runnable dependency installation, so the preserved test files and assertions are the behavioral baseline. No failing assertion was removed to obtain a green migration. Pre-existing unrelated working-tree modifications and deletions, especially removed documentation and CI files, were not restored.

The workspace has 44 members plus the private root project:

- 11 publishable support libraries in `packages/*`.
- Private `@tarakamail/test-fixtures`.
- Publishable `@tarakamail/core` and unscoped `tarakamail` application packages.
- 29 extracted built-in plugins plus imported `@tarakamail/plugin-redis` in `plugins/*`.

Node is pinned to 26.4.0 in `.node-version` for fnm, pnpm to 11.15.1, TypeScript to 7.0.2, and unbuild to 3.6.1. Published packages declare Node `>=22`.

## Upstream provenance

Snapshots were taken from the upstream default branches on 2026-07-21 without Git history. Source, tests, runtime data, attribution, and license files were retained; upstream CI, hooks, and release automation were omitted. All captured repositories use the MIT license.

| Upstream URL | Original package | Version | Branch | Commit | Destination / new package | Test status |
| --- | --- | --- | --- | --- | --- | --- |
| https://github.com/haraka/email-address | `@haraka/email-address` | 3.1.6 | `main` | `4bea96181e4db2718cc523876856e2c0f32ea7fc` | `packages/email-address` / `@tarakamail/email-address` | pass |
| https://github.com/haraka/haraka-config | `haraka-config` | 1.6.3 | `master` | `d65d3ecca939d12c9a9a436e43dc009e8783dafe` | `packages/config` / `@tarakamail/config` | pass |
| https://github.com/haraka/haraka-constants | `haraka-constants` | 1.0.8 | `master` | `09d7fff8a76066a73ff2319d2a4b1aba37d6004b` | `packages/constants` / `@tarakamail/constants` | pass |
| https://github.com/haraka/haraka-dsn | `haraka-dsn` | 1.2.1 | `master` | `07eb73f2ddd694691d061ed71912395a28afc715` | `packages/dsn` / `@tarakamail/dsn` | pass |
| https://github.com/haraka/email-message | `haraka-email-message` | 1.4.1 | `master` | `ab00270888cf1d86babe0aa40e4d4010862b5300` | `packages/email-message` / `@tarakamail/email-message` | pass |
| https://github.com/haraka/message-stream | `haraka-message-stream` | 2.0.6 | `master` | `68bb80ba2b1ca1916a2748578ac3ed1d0994762d` | `packages/message-stream` / `@tarakamail/message-stream` | pass |
| https://github.com/haraka/haraka-net-utils | `haraka-net-utils` | 1.9.2 | `master` | `a8481514db9993eb4b07110042b9b13252672194` | `packages/net-utils` / `@tarakamail/net-utils` | pass |
| https://github.com/haraka/haraka-notes | `haraka-notes` | 1.1.3 | `master` | `008ca671790a80ff2b6e4b4e239fb141d7f7bbf5` | `packages/notes` / `@tarakamail/notes` | pass |
| https://github.com/haraka/haraka-results | `haraka-results` | 2.4.0 | `master` | `3b6e2ce934205c4d453cec2cc7592be04417a92e` | `packages/results` / `@tarakamail/results` | pass |
| https://github.com/haraka/haraka-tld | `haraka-tld` | 1.3.6 | `master` | `86ed915c9234c03b3af162125a821042755942eb` | `packages/tld` / `@tarakamail/tld` | pass |
| https://github.com/haraka/haraka-utils | `haraka-utils` | 2.2.1 | `master` | `4270d6335a1472bf942020c4214b8ee6b4394ba8` | `packages/utils` / `@tarakamail/utils` | pass |
| https://github.com/haraka/test-fixtures | `haraka-test-fixtures` | 1.7.2 | `master` | `cf4b4dd4536f4e086b68789afa87f25762dc15d1` | `packages/test-fixtures` / private `@tarakamail/test-fixtures` | pass |
| https://github.com/haraka/haraka-plugin-redis | `haraka-plugin-redis` | 2.1.0 | `master` | `ceafb3f5823b81fd548bbdf85313ff20beb5c7be` | `plugins/redis` / `@tarakamail/plugin-redis` | pass with local Redis |

## Support dependency mapping

Every internal manifest dependency uses `workspace:^`; `pnpm pack` rewrites it to the corresponding caret range. Ordinary third-party packages remain npm dependencies.

| Old request | Workspace request |
| --- | --- |
| `@haraka/email-address` | `@tarakamail/email-address` |
| `haraka-config` | `@tarakamail/config` |
| `haraka-constants` | `@tarakamail/constants` |
| `haraka-dsn` | `@tarakamail/dsn` |
| `haraka-email-message` | `@tarakamail/email-message` |
| `haraka-message-stream` | `@tarakamail/message-stream` |
| `haraka-net-utils` | `@tarakamail/net-utils` |
| `haraka-notes` | `@tarakamail/notes` |
| `haraka-results` | `@tarakamail/results` |
| `haraka-tld` | `@tarakamail/tld` |
| `haraka-utils` | `@tarakamail/utils` |
| `haraka-test-fixtures` | `@tarakamail/test-fixtures` |
| `haraka-plugin-redis` | `@tarakamail/plugin-redis` |
| former Haraka root implementation | `@tarakamail/core` and `tarakamail` |

## Built-in plugin mapping

Runtime IDs are compatibility API and remain exact. Directory and package names flatten `/`, `.`, and `_` to `-`. `plugins/plugin-map.json` is the machine-readable mapping for the 29 extracted built-ins; Redis is added by the application registry.

| Runtime ID | Workspace | Package |
| --- | --- | --- |
| `auth/auth_base` | `plugins/auth-base` | `@tarakamail/plugin-auth-base` |
| `auth/auth_bridge` | `plugins/auth-bridge` | `@tarakamail/plugin-auth-bridge` |
| `auth/auth_proxy` | `plugins/auth-proxy` | `@tarakamail/plugin-auth-proxy` |
| `auth/auth_vpopmaild` | `plugins/auth-vpopmaild` | `@tarakamail/plugin-auth-vpopmaild` |
| `auth/flat_file` | `plugins/auth-flat-file` | `@tarakamail/plugin-auth-flat-file` |
| `block_me` | `plugins/block-me` | `@tarakamail/plugin-block-me` |
| `data.signatures` | `plugins/data-signatures` | `@tarakamail/plugin-data-signatures` |
| `delay_deny` | `plugins/delay-deny` | `@tarakamail/plugin-delay-deny` |
| `prevent_credential_leaks` | `plugins/prevent-credential-leaks` | `@tarakamail/plugin-prevent-credential-leaks` |
| `process_title` | `plugins/process-title` | `@tarakamail/plugin-process-title` |
| `profile` | `plugins/profile` | `@tarakamail/plugin-profile` |
| `queue/deliver` | `plugins/queue-deliver` | `@tarakamail/plugin-queue-deliver` |
| `queue/discard` | `plugins/queue-discard` | `@tarakamail/plugin-queue-discard` |
| `queue/lmtp` | `plugins/queue-lmtp` | `@tarakamail/plugin-queue-lmtp` |
| `queue/qmail-queue` | `plugins/queue-qmail-queue` | `@tarakamail/plugin-queue-qmail-queue` |
| `queue/quarantine` | `plugins/queue-quarantine` | `@tarakamail/plugin-queue-quarantine` |
| `queue/smtp_bridge` | `plugins/queue-smtp-bridge` | `@tarakamail/plugin-queue-smtp-bridge` |
| `queue/smtp_forward` | `plugins/queue-smtp-forward` | `@tarakamail/plugin-queue-smtp-forward` |
| `queue/smtp_proxy` | `plugins/queue-smtp-proxy` | `@tarakamail/plugin-queue-smtp-proxy` |
| `queue/test` | `plugins/queue-test` | `@tarakamail/plugin-queue-test` |
| `rcpt_to.host_list_base` | `plugins/rcpt-to-host-list-base` | `@tarakamail/plugin-rcpt-to-host-list-base` |
| `rcpt_to.in_host_list` | `plugins/rcpt-to-in-host-list` | `@tarakamail/plugin-rcpt-to-in-host-list` |
| `record_envelope_addresses` | `plugins/record-envelope-addresses` | `@tarakamail/plugin-record-envelope-addresses` |
| `reseed_rng` | `plugins/reseed-rng` | `@tarakamail/plugin-reseed-rng` |
| `status` | `plugins/status` | `@tarakamail/plugin-status` |
| `tarpit` | `plugins/tarpit` | `@tarakamail/plugin-tarpit` |
| `tls` | `plugins/tls` | `@tarakamail/plugin-tls` |
| `toobusy` | `plugins/toobusy` | `@tarakamail/plugin-toobusy` |
| `xclient` | `plugins/xclient` | `@tarakamail/plugin-xclient` |
| `redis` | `plugins/redis` | `@tarakamail/plugin-redis` |

## Live types and build rules

- Each publishable export has conditions in this exact order: `@tarakamail/source`, `types`, `import`, `default`. Source is included in every tarball because published consumers may explicitly enable the source condition.
- TypeScript uses `moduleResolution: "Bundler"` and `customConditions: ["@tarakamail/source"]`. Development and tests run with that condition and can work with every `dist` directory removed.
- Relative specifiers in `.ts` sources are extensionless. `tools/check-imports.mjs` rejects source-relative `.js`/`.ts` suffixes and rejects extensionless relative specifiers in emitted `.js` and `.d.ts`.
- unbuild uses the Rollup builder with preserved modules, pure ESM, `.js` output, and no declaration generation. Runtime output is unbundled even though unbuild reports aggregate entry sizes.
- TypeScript 7 no longer provides the programmatic compiler API used by declaration plugins. Declarations are emitted separately by `tsc -p tsconfig.build.json`, then `tools/rewrite-declarations.mjs` appends `.js` to relative declaration specifiers.
- `rollup-plugin-dts` is an eagerly imported transitive dependency of unbuild even when declarations are disabled. `patches/rollup-plugin-dts@6.4.1.patch` makes that import safe under TypeScript 7; it does not use the removed API or emit declarations. The peer allowance is limited to the unbuild/dts dependency paths.
- unbuild checks export targets before the later TypeScript CLI step, so it warns that declaration files are absent during its phase. `failOnWarn: false` is intentional; the complete build and validators require the declarations afterward.
- `tools/make-executable.mjs` restores executable mode on `tarakamail`'s built CLI. Both `tarakamail` and compatibility `haraka` bins target `dist/cli.js`.

## CommonJS-to-ESM compatibility recipes

- Convert static `require()` calls to imports. Keep `createRequire(import.meta.url)` for the VM loader, optional native/CommonJS modules, package discovery, and other truly synchronous compatibility boundaries.
- Convert `module.exports` objects to a mutable default export plus named exports for current properties. Do not freeze or copy the default object: existing tests and plugins replace methods on logger, outbound, config, and plugin objects.
- Replace `__filename`/`__dirname` with `fileURLToPath(import.meta.url)` and `dirname()`. Resolve package data from the package root, not from `src` or `dist` accidentally.
- Built-in plugins are async-imported and preloaded once at server startup. Hook execution, registration, ordering, priority, and inheritance remain synchronous after preload.
- The app owns the complete built-in registry and injects it with `server.plugins.set_builtin_plugins()`. Core does not import that registry. Redis is the sole intentional core-to-plugin runtime dependency because outbound TLS already uses it.
- Local and installed CommonJS plugins still execute in the VM sandbox. Configuration precedence, inheritance, and direct legacy Haraka-module mappings are preserved where a TarakaMail equivalent exists. External npm plugins continue to resolve their own dependencies.
- Legacy built-ins expected constants and `server` as VM globals. Before registering preloaded ESM built-ins, core exposes the same compatibility bindings on the Node global object.
- ESM cycles cannot read a default export before initialization. Outbound `HMailItem` receives outbound and queue APIs through narrow setters, and `Connection` receives the server API through a setter. This preserves the old mutable objects without a broader outbound/server redesign.
- Cluster workers must re-execute a real ESM file. The CLI sets `process.argv[1]` to `src/index.ts` during live-source execution and `dist/index.js` in built packages; the removed CommonJS `haraka.js` path is invalid.

## Assets, configuration, and tests

- Package assets are copied explicitly: TLD/public-suffix lists, core and app default configuration, Redis configuration, bounce templates/images, and other plugin data are included in published tarballs.
- Runtime asset paths must work identically from `src` and `dist`. A path based on the module directory generally needs one parent for package-root data. The application version lookup is an example.
- Test fixtures that previously reassigned CommonJS `__dirname` now use a mutable fixture-directory variable; ESM path bindings are immutable.
- Tests live with their owning workspaces. Shared helpers are in private `@tarakamail/test-fixtures`; app installation fixtures stay under `packages/tarakamail`.
- The app install scaffold does not restore removed documentation. It copies `docs/Plugins.md` only when available and still creates the config, plugins, package, README, hostname, and internal command key files.
- Core test-only development dependencies on selected built-ins exercise ESM loader inheritance and hooks. This creates a development-only core/TLS workspace cycle; core's published runtime dependencies still include no built-in plugin other than Redis.
- Results and test-fixtures also form a development-only test cycle inherited from shared fixture usage.
- Network suites need permission to bind local DNS, UDP, SMTP, and TLS sockets. Redis tests need a local Redis service. File-watch tests can hit sandbox descriptor limits; these are environmental requirements, not skipped assertions.

## Behavioral deviations and compatibility limits

- The agreed asynchronous boundary is at application/server startup while ESM plugins preload. No plugin hook API was made asynchronous.
- Pure ESM packages cannot be synchronously `require()`d by new consumers. Local and installed CommonJS plugin compatibility is supplied by the existing VM loader, not by dual-publishing core packages.
- Named plugin exports are a snapshot of the original `exports.*` members. The default export remains the authoritative mutable compatibility object.
- The default inherited Haraka `config/plugins` still mentions optional ecosystem plugins. A minimal core server works with only included plugins (verified with `queue/discard`); explicitly configured missing plugins follow the established `Loading plugin ... failed: No plugin with this name found` loader path.
- An installed tarball consumer that tests all unpublished packages together must override internal names to the local tarballs. A normal release does not need this because all internal versions are published as a set.

## Deferred optional Haraka packages

None of these former root optional dependencies were imported or declared: `@haraka/ocsp`, `haraka-plugin-access`, `haraka-plugin-aliases`, `haraka-plugin-asn`, `haraka-plugin-attachment`, `haraka-plugin-bounce`, `haraka-plugin-clamd`, `haraka-plugin-dcc`, `haraka-plugin-dkim`, `haraka-plugin-dns-list`, `haraka-plugin-early_talker`, `haraka-plugin-fcrdns`, `haraka-plugin-geoip`, `haraka-plugin-greylist`, `haraka-plugin-headers`, `haraka-plugin-helo.checks`, `haraka-plugin-karma`, `haraka-plugin-known-senders`, `haraka-plugin-limit`, `haraka-plugin-mail_from.is_resolvable`, `haraka-plugin-messagesniffer`, `haraka-plugin-qmail-deliverable`, `haraka-plugin-relay`, `haraka-plugin-rspamd`, `haraka-plugin-spamassassin`, `haraka-plugin-spf`, `haraka-plugin-syslog`, and `haraka-plugin-uribl`.

## Verification ledger

Verified with fnm Node 26.4.0 and pnpm 11.15.1 on 2026-07-21.

| Area | State | Evidence / notes |
| --- | --- | --- |
| Frozen installation | pass | `pnpm install --frozen-lockfile`; one root lockfile, no npm lockfile |
| Internal dependency and export audit | pass | all `@tarakamail/*` manifest edges use `workspace:^`; all conditional exports have required order |
| Typecheck | pass | recursive TypeScript 7 `tsc --noEmit` |
| Tests | pass | recursive package tests, including 414 core tests and all built-in smoke imports; Redis uses local service |
| Build and clean rebuild | pass | recursive unbuild + TypeScript declaration builds; root clean script uses `pnpm -r run clean` to avoid pnpm's built-in `clean` command |
| Live source | pass | app registry and core loader run under `@tarakamail/source` with all `dist` directories absent |
| Import extension validation | pass | extensionless source; `.js` relative specifiers in emitted JS and declarations |
| Loader compatibility | pass | built-in ESM, local/installed CommonJS, inheritance, config lookup, hook priority/order, missing-plugin error |
| Application | pass | 30-entry registry, both CLI aliases, install scaffold, list/version commands, packed minimal SMTP server on localhost |
| Tarballs | pass | 43 publishable workspaces packed; source, JS, declarations, assets, manifest, and executable CLI checked |
| `publint` | pass | strict validation for all 43 publishable packages |
| Are The Types Wrong | pass | all 43 tarballs with the `esm-only` profile |
| Clean consumer | pass | all 43 local tarballs installed together; every library/plugin and `tarakamail/registry` imported from emitted ESM |
| Deferred packages | pass | absent from manifests/lockfile; minimal included-plugin server starts without them |

## Future package/plugin checklist

1. Capture the upstream URL, default branch, exact commit SHA, original name/version, license, and date before editing.
2. Copy source, tests, required runtime assets, attribution, and license only. Omit Git history, CI, hooks, coverage, and release automation.
3. Choose `packages/<name>` for support/core objects or `plugins/<flattened-id>` for a plugin. Use `@tarakamail/<name>` or `@tarakamail/plugin-<name>`.
4. Add the workspace to this provenance table immediately and mark its test status accurately.
5. Replace internal Haraka dependency names with `@tarakamail/*` and `workspace:^`; leave ordinary third-party dependencies external.
6. Convert implementation and tests mechanically to `.ts` ESM. Preserve mutable default objects and add `any`/casts instead of redesigning APIs.
7. Keep relative source imports extensionless. Add package exports with source/types/import/default ordering and include `src`, `dist`, licenses, and runtime assets in `files`.
8. For a plugin, expose named exports, add the exact runtime ID to `plugins/plugin-map.json` and the app registry, and test preload, register, hooks, inheritance, and config.
9. Check all `import.meta.url` paths from both source and built layouts. Test any executable or worker path from an installed tarball.
10. Run package typecheck/tests after migration, then recursive frozen install/typecheck/test/clean/build/import validation.
11. Pack the package and test emitted ESM, declarations, assets, executable bits, `publint --strict`, and Are The Types Wrong. For unpublished internal packages, test all tarballs together with local overrides.
12. Record new caveats, environmental requirements, deviations, failures, and deferred dependencies here before considering the migration complete.

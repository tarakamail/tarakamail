# TarakaMail monorepo migration

This is the living migration record for the TypeScript 7, pure-ESM pnpm monorepo. Update it after every future package or plugin migration. It records decisions that are easy to lose once the CommonJS sources and standalone upstream repositories are no longer nearby.

## Baseline and scope

The migration started from TarakaMail/Haraka 3.3.2. The checkout had no `node_modules`, npm lockfile, or runnable dependency installation, so the preserved test files and assertions are the behavioral baseline. No failing assertion was removed to obtain a green migration. Pre-existing unrelated working-tree modifications and deletions, especially removed documentation and CI files, were not restored.

The workspace has 93 members plus the private root project:

- 11 publishable support libraries in `packages/*`.
- Private `@tarakamail/test-fixtures`.
- Publishable `@tarakamail/core` and unscoped `tarakamail` application packages.
- 29 extracted built-in plugins, imported `@tarakamail/plugin-redis`, and 49 imported Haraka ecosystem plugins in `plugins/*`.

Node is pinned to 26.4.0 in `.node-version` for fnm, pnpm to 11.15.1, TypeScript to 7.0.2, and unbuild to 3.6.1. Published packages declare Node `>=22`.

## Upstream provenance

Snapshots were taken from the upstream default branches on 2026-07-21. The 62 Haraka-owned standalone source histories listed below were subsequently rewritten beneath their monorepo destinations and attached as parents of the TypeScript/ESM migration commit; the existing `haraka/Haraka` ancestry remains its first parent. Source, tests, runtime data, attribution, and applicable license files were retained; upstream CI, hooks, changelogs, contributor lists, and release automation were omitted. Most captured repositories use the MIT license. `haraka-plugin-wildduck` is EUPL-1.1+ and retains its package-level license; `haraka-plugin-graph` declares no license and must not be published until upstream licensing is clarified.

The path rewrite gives each package and ecosystem plugin usable pre-monorepo history (for example, `git log -- packages/config`). Rewritten commits have new object IDs because Git commit IDs include their file paths. The note ref `refs/notes/haraka-upstream` records each imported tip's upstream URL, original commit ID, source branch, and monorepo destination; publish that ref with `git push origin refs/notes/haraka-upstream` whenever publishing this history rewrite.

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

### Ecosystem plugin snapshots

The live Haraka organization inventory contains 52 plugin-named repositories. Redis was already present. `haraka-plugin-template` is explicitly scaffolding rather than a runtime plugin, and the current `plugin-ecsd` default branch is an unchanged copy of that template despite its repository description; both are recorded as exclusions below. The remaining 49 runtime plugins were imported.

| Upstream URL | Original package | Version | License | Branch | Commit | Destination / new package | Test status |
| --- | --- | --- | --- | --- | --- | --- | --- |
| https://github.com/haraka/haraka-plugin-access | `haraka-plugin-access` | 1.4.0 | MIT | `master` | `5c7dbd455e64a1728f176ead93e7c93ffb1833dc` | `plugins/access` / `@tarakamail/plugin-access` | pass |
| https://github.com/haraka/haraka-plugin-aliases | `haraka-plugin-aliases` | 1.1.0 | MIT | `master` | `07376ffa5941c27b1c0834214a30662218a58cfb` | `plugins/aliases` / `@tarakamail/plugin-aliases` | pass |
| https://github.com/haraka/haraka-plugin-asn | `haraka-plugin-asn` | 2.2.0 | MIT | `master` | `c7c4e3159ef9fdea4f1fe6eadcb4e398938e47bb` | `plugins/asn` / `@tarakamail/plugin-asn` | pass |
| https://github.com/haraka/haraka-plugin-attachment | `haraka-plugin-attachment` | 1.2.1 | MIT | `master` | `618c4b7cce773285c7386a36644f2a77b9e03e7f` | `plugins/attachment` / `@tarakamail/plugin-attachment` | pass |
| https://github.com/haraka/haraka-plugin-auth-imap | `haraka-plugin-auth-imap` | 1.0.3 | MIT | `master` | `ac68aadda763606fef2076d252c7f7fb31a8ec61` | `plugins/auth-imap` / `@tarakamail/plugin-auth-imap` | pass |
| https://github.com/haraka/haraka-plugin-auth-ldap | `haraka-plugin-auth-ldap` | 1.1.0 | MIT | `master` | `b1db55b458d1cb7af8887c6366edee995be70986` | `plugins/auth-ldap` / `@tarakamail/plugin-auth-ldap` | pass |
| https://github.com/haraka/haraka-plugin-avg | `haraka-plugin-avg` | 1.1.1 | MIT | `master` | `a97222522482d53ee5889217eac64b36779048df` | `plugins/avg` / `@tarakamail/plugin-avg` | pass |
| https://github.com/haraka/haraka-plugin-bounce | `haraka-plugin-bounce` | 2.2.1 | MIT | `master` | `8c351a2efe6c9f3ebf03991a57b5b23041f8c3af` | `plugins/bounce` / `@tarakamail/plugin-bounce` | pass |
| https://github.com/haraka/haraka-plugin-clamd | `haraka-plugin-clamd` | 1.0.6 | MIT | `master` | `144869dacb6a10463b36e3bec71950db45321a0c` | `plugins/clamd` / `@tarakamail/plugin-clamd` | pass |
| https://github.com/haraka/haraka-plugin-dcc | `haraka-plugin-dcc` | 1.1.1 | MIT | `master` | `ecbd15c633cdc66243245ac5051be35c834ad4f6` | `plugins/dcc` / `@tarakamail/plugin-dcc` | pass |
| https://github.com/haraka/haraka-plugin-dkim | `haraka-plugin-dkim` | 1.2.0 | MIT | `master` | `59730310ffea997b8656efe7e12bc150be850ef3` | `plugins/dkim` / `@tarakamail/plugin-dkim` | pass |
| https://github.com/haraka/haraka-plugin-dmarc-perl | `haraka-plugin-dmarc-perl` | 1.0.3 | MIT | `master` | `ff47862e76b9c6498cb30cdb8e1f58137466e6bb` | `plugins/dmarc-perl` / `@tarakamail/plugin-dmarc-perl` | pass |
| https://github.com/haraka/haraka-plugin-dns-list | `haraka-plugin-dns-list` | 1.3.0 | MIT | `master` | `2c17143693c5f2cb6ca410cc991d5584a3aa4a43` | `plugins/dns-list` / `@tarakamail/plugin-dns-list` | pass |
| https://github.com/haraka/haraka-plugin-dovecot | `haraka-plugin-dovecot` | 0.3.1 | MIT | `master` | `2ec4f497c7a0dc1a0f408f6a55ac90573c1bdddc` | `plugins/dovecot` / `@tarakamail/plugin-dovecot` | pass |
| https://github.com/haraka/haraka-plugin-early_talker | `haraka-plugin-early_talker` | 1.0.3 | MIT | `master` | `4a9c11a5acdd763cba62007723afc63436d06429` | `plugins/early-talker` / `@tarakamail/plugin-early-talker` | pass |
| https://github.com/haraka/haraka-plugin-elasticsearch | `haraka-plugin-elasticsearch` | 8.2.1 | MIT | `master` | `fcb786f396dd2a8ff3fd73f2921fd57e9ee008c5` | `plugins/elasticsearch` / `@tarakamail/plugin-elasticsearch` | pass |
| https://github.com/haraka/haraka-plugin-esets | `haraka-plugin-esets` | 1.0.2 | MIT | `master` | `8bb9ee9ccc5b6d75f167f3e8795188991acb6b24` | `plugins/esets` / `@tarakamail/plugin-esets` | pass |
| https://github.com/haraka/haraka-plugin-fcrdns | `haraka-plugin-fcrdns` | 1.2.1 | MIT | `master` | `f256d5d446d6966396092c7e7d167a1108b652fe` | `plugins/fcrdns` / `@tarakamail/plugin-fcrdns` | pass |
| https://github.com/haraka/haraka-plugin-geoip | `haraka-plugin-geoip` | 1.1.2 | MIT | `master` | `cd5f30c190d4a2c3db078a9bc9f314285d28f1f3` | `plugins/geoip` / `@tarakamail/plugin-geoip` | pass |
| https://github.com/haraka/haraka-plugin-graph | `haraka-plugin-graph` | 1.0.7 | not declared | `master` | `e1652ccb517944e5f83f6de15610e1fb17dd0c13` | `plugins/graph` / `@tarakamail/plugin-graph` | pass; publication blocked |
| https://github.com/haraka/haraka-plugin-greylist | `haraka-plugin-greylist` | 1.2.1 | MIT | `master` | `15bf602785289c82a37fd494c72dfd00a07c73a3` | `plugins/greylist` / `@tarakamail/plugin-greylist` | pass with local Redis |
| https://github.com/haraka/haraka-plugin-headers | `haraka-plugin-headers` | 1.2.0 | MIT | `master` | `21ce3e3ff43c3ff2b2437cba5f963f6a89596942` | `plugins/headers` / `@tarakamail/plugin-headers` | pass |
| https://github.com/haraka/haraka-plugin-helo.checks | `haraka-plugin-helo.checks` | 1.1.3 | MIT | `master` | `e602d82d9584def6eb6fd23a3c13898868229d72` | `plugins/helo-checks` / `@tarakamail/plugin-helo-checks` | pass |
| https://github.com/haraka/haraka-plugin-karma | `haraka-plugin-karma` | 2.5.2 | MIT | `master` | `19501fd6281db56b4f097f7cda319db79bbad63d` | `plugins/karma` / `@tarakamail/plugin-karma` | pass |
| https://github.com/haraka/haraka-plugin-known-senders | `haraka-plugin-known-senders` | 1.2.0 | MIT | `master` | `6ab74d986e76c0f77415f73591e0498a77c2eb1b` | `plugins/known-senders` / `@tarakamail/plugin-known-senders` | pass with local Redis |
| https://github.com/haraka/haraka-plugin-ldap | `haraka-plugin-ldap` | 1.2.1 | MIT | `master` | `8dbde8073b1cf5d4b586f6cbd87e571ec21ff860` | `plugins/ldap` / `@tarakamail/plugin-ldap` | unit pass; LDAP integration requires service |
| https://github.com/haraka/haraka-plugin-limit | `haraka-plugin-limit` | 1.3.2 | MIT | `master` | `058164c03ba85168bfbd20c10363490d371e08c7` | `plugins/limit` / `@tarakamail/plugin-limit` | pass |
| https://github.com/haraka/haraka-plugin-log-reader | `haraka-plugin-log-reader` | 1.1.1 | MIT | `master` | `4531855e607e590795704fcbdf1b8fe1ee687acc` | `plugins/log-reader` / `@tarakamail/plugin-log-reader` | pass |
| https://github.com/haraka/haraka-plugin-mail_from.is_resolvable | `haraka-plugin-mail_from.is_resolvable` | 1.3.0 | MIT | `master` | `e00bb30ee6d6cfc49255c66156a2c58b748719a1` | `plugins/mail-from-is-resolvable` / `@tarakamail/plugin-mail-from-is-resolvable` | pass |
| https://github.com/haraka/haraka-plugin-mailauth | `haraka-plugin-mailauth` | 1.2.0 | MIT | `master` | `dd52fc181d4acff5a28e66a8cc45c6bcc43caf7f` | `plugins/mailauth` / `@tarakamail/plugin-mailauth` | pass |
| https://github.com/haraka/haraka-plugin-messagesniffer | `haraka-plugin-messagesniffer` | 1.0.2 | MIT | `master` | `e128674d5337f7f4b91ebd5a3b2ba83120ad09ae` | `plugins/messagesniffer` / `@tarakamail/plugin-messagesniffer` | pass |
| https://github.com/haraka/haraka-plugin-milter | `haraka-plugin-milter` | 1.0.0 | MIT | `master` | `eb07f73bd1003416c5e76307f51b110fe476e28e` | `plugins/milter` / `@tarakamail/plugin-milter` | pass |
| https://github.com/haraka/haraka-plugin-outbound-rate-limit | `haraka-plugin-outbound-rate-limit` | 1.0.3 | MIT | `master` | `b04085c291f004e121347c4c411d959bbd53b543` | `plugins/outbound-rate-limit` / `@tarakamail/plugin-outbound-rate-limit` | pass |
| https://github.com/haraka/haraka-plugin-p0f | `haraka-plugin-p0f` | 1.0.15 | MIT | `master` | `1fe7fc6373f19d387069227abf4185442a818a5e` | `plugins/p0f` / `@tarakamail/plugin-p0f` | pass |
| https://github.com/haraka/haraka-plugin-qmail-deliverable | `haraka-plugin-qmail-deliverable` | 1.4.0 | MIT | `master` | `776646af79868c7f3d5f5b2d9a77d2ae1022bb4c` | `plugins/qmail-deliverable` / `@tarakamail/plugin-qmail-deliverable` | pass |
| https://github.com/haraka/haraka-plugin-queue-rabbitmq | `haraka-plugin-queue-rabbitmq` | 1.0.1 | MIT | `master` | `a25403542b4a963dc4a82a27a3b0e18f60cfae8a` | `plugins/queue-rabbitmq` / `@tarakamail/plugin-queue-rabbitmq` | pass |
| https://github.com/haraka/haraka-plugin-rcpt_to-strip-tagging | `haraka-plugin-rcpt_to-strip-tagging` | 1.0.0 | MIT | `master` | `e9ec45b74f48423ce46070cf7167bd83b7d3a4dc` | `plugins/rcpt-to-strip-tagging` / `@tarakamail/plugin-rcpt-to-strip-tagging` | pass |
| https://github.com/haraka/haraka-plugin-rcpt-ldap | `haraka-plugin-rcpt-ldap` | 1.1.0 | MIT | `master` | `510d0f0e22cfcb454e0037339e63b119e1a69988` | `plugins/rcpt-ldap` / `@tarakamail/plugin-rcpt-ldap` | pass |
| https://github.com/haraka/haraka-plugin-rcpt-postgresql | `haraka-plugin-rcpt-postgresql` | 1.0.2 | MIT | `master` | `450fde8e993c5b8275ff61b17f50e38568902f57` | `plugins/rcpt-postgresql` / `@tarakamail/plugin-rcpt-postgresql` | pass |
| https://github.com/haraka/haraka-plugin-recipient-routes | `haraka-plugin-recipient-routes` | 1.4.0 | MIT | `master` | `86c5f17dc3c5b1e4355b6ce2898af06017accbf0` | `plugins/recipient-routes` / `@tarakamail/plugin-recipient-routes` | pass |
| https://github.com/haraka/haraka-plugin-relay | `haraka-plugin-relay` | 1.0.2 | MIT | `master` | `a34a3d9da2ccf46a1c3f3ca6f5cf33da4f333321` | `plugins/relay` / `@tarakamail/plugin-relay` | pass |
| https://github.com/haraka/haraka-plugin-rspamd | `haraka-plugin-rspamd` | 1.6.1 | MIT | `master` | `d5a3913ca2667e54d22488afbcf7b05c01c0cafb` | `plugins/rspamd` / `@tarakamail/plugin-rspamd` | pass |
| https://github.com/haraka/haraka-plugin-spamassassin | `haraka-plugin-spamassassin` | 1.1.2 | MIT | `master` | `8a4d251ad170914aa7a4511bb504b1fa7f1a591c` | `plugins/spamassassin` / `@tarakamail/plugin-spamassassin` | pass |
| https://github.com/haraka/haraka-plugin-spf | `haraka-plugin-spf` | 1.3.0 | MIT | `master` | `93540f19ce7bc86cf0878ad4de2528784cad8fe0` | `plugins/spf` / `@tarakamail/plugin-spf` | pass |
| https://github.com/haraka/haraka-plugin-syslog | `haraka-plugin-syslog` | 1.1.2 | MIT | `master` | `71228ae252ed0758c22438a689969d86ce4eb172` | `plugins/syslog` / `@tarakamail/plugin-syslog` | pass |
| https://github.com/haraka/haraka-plugin-uribl | `haraka-plugin-uribl` | 2.0.0 | MIT | `master` | `e36c5faf6fcf44d68701fb59da55397db3c4a8c0` | `plugins/uribl` / `@tarakamail/plugin-uribl` | pass |
| https://github.com/haraka/haraka-plugin-vmta | `haraka-plugin-vmta` | 0.5.9 | MIT | `master` | `c15b36f529ea340f6d4812cc15441797af2fdf7f` | `plugins/vmta` / `@tarakamail/plugin-vmta` | pass |
| https://github.com/haraka/haraka-plugin-watch | `haraka-plugin-watch` | 2.2.4 | MIT | `master` | `062bd8cc484f0ec7f7f2eef0b68366db1a66ee68` | `plugins/watch` / `@tarakamail/plugin-watch` | pass |
| https://github.com/haraka/haraka-plugin-wildduck | `haraka-plugin-wildduck` | 5.8.38 | EUPL-1.1+ | `master` | `bb2d58e893df2756f9109bd162ae5fe205ceec20` | `plugins/wildduck` / `@tarakamail/plugin-wildduck` | pass |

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

## Plugin mapping

Runtime IDs are compatibility API and remain exact. Directory and package names flatten `/`, `.`, and `_` to `-`. `plugins/plugin-map.json` is the canonical machine-readable mapping for all 79 plugin packages. `tools/sync-plugin-registry.mjs` derives the application registry and its workspace dependencies from that map; use `--check` in validation.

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
- Extensionless applies to relative source imports. Explicit `.js` is required for deep imports into external CommonJS packages when Node's ESM resolver cannot infer a file or directory index (for example `mailauth/lib/arc/index.js`); the build cannot rewrite package subpaths safely.
- unbuild uses the Rollup builder with preserved modules, pure ESM, `.js` output, and no declaration generation. Runtime output is unbundled even though unbuild reports aggregate entry sizes.
- TypeScript 7 no longer provides the programmatic compiler API used by declaration plugins. Declarations are emitted separately by `tsc -p tsconfig.build.json`, then `tools/rewrite-declarations.mjs` appends `.js` to relative declaration specifiers.
- `rollup-plugin-dts` is an eagerly imported transitive dependency of unbuild even when declarations are disabled. `patches/rollup-plugin-dts@6.4.1.patch` makes that import safe under TypeScript 7; it does not use the removed API or emit declarations. The peer allowance is limited to the unbuild/dts dependency paths.
- unbuild checks export targets before the later TypeScript CLI step, so it warns that declaration files are absent during its phase. `failOnWarn: false` is intentional; the complete build and validators require the declarations afterward.
- `tools/make-executable.mjs` restores executable mode on `tarakamail`'s built CLI. The compatibility `haraka` bin alias was removed; only `tarakamail` targets `dist/cli.js`.

## CommonJS-to-ESM compatibility recipes

- The bootstrap-only CommonJS converter has been removed. Do not emulate CommonJS by creating local `module`/`exports` objects, synthetic `__cjsImport*` bindings, or a switch-based `require()` facade. `tools/check-imports.mjs` rejects those translation artifacts.
- Convert static `require()` calls to imports. Keep `createRequire(import.meta.url)` for optional native/CommonJS modules, package discovery, and other truly synchronous compatibility boundaries.
- Convert `module.exports` objects to a mutable default export plus named exports for current properties. Do not freeze or copy the default object: existing tests and plugins replace methods on logger, outbound, config, and plugin objects.
- ESM module namespace objects are immutable. Tests that monkey-patch Node built-ins must import the mutable default CommonJS object (for example `import fs from 'node:fs'`) and the implementation under test must reference that same object. Do not assign to an `import * as fs` namespace.
- The CommonJS plugin VM sandbox was removed. Plugins load through native dynamic `import(pathToFileURL(...))`: ESM files natively, CommonJS files/packages via Node interop with `module.exports` surfacing as the default export.
- Built-in ESM plugin loading is asynchronous. Tests and application startup must await `createServer()`/plugin preloading before connecting; hook execution stays synchronous after preload. Plugin-owned dynamic lookups such as LMTP's `this.haraka_require('outbound')` remain runtime compatibility calls.
- Declaration emit can report TS4094 when an exported inferred value contains an anonymous class with private fields. Give the exported binding a nameable type or use a narrowly scoped `any` at the compatibility facade; do not expose duplicate `export const name = name` declarations.
- Replace `__filename`/`__dirname` with `fileURLToPath(import.meta.url)` and `dirname()`. Resolve package data from the package root, not from `src` or `dist` accidentally.

## Native plugin loading

- All plugins load through native dynamic `import(pathToFileURL(...))`; the CommonJS VM sandbox is gone. Exports are Object.assign'ed onto the Plugin instance exactly like built-ins.
- The plugin contract supplies context as instance properties (`this.server`, `this.config`, `this.environment`, log methods). Constants come from importing `@tarakamail/core/constants`, and a plugin locates its own directory via `import.meta.url`. Hook methods stay camelCase (`hookConnect`) and map to snake_case SMTP hook ids. There are no injected globals, no `require('./config')`, and no `__dirname` emulation.
- Inheritance: parents that are built-ins resolve synchronously from the preload cache unchanged; FILE and PACKAGE parents now return a promise. Plugin `register()` must be async and `await this.inherits(...)`; `_registerPlugin` awaits `register()`.
- Built-in preloading is fault-tolerant per plugin: a broken optional built-in logs `[CRIT]` and boot continues. Failure becomes fatal only if that plugin is enabled in `config/plugins` (ignoreBadPlugins semantics preserved).

## Repository metadata

- MIT package copyright notices were consolidated into the repository-level `LICENSE`; redundant workspace-level MIT license copies were removed. WildDuck remains EUPL-1.1+ and retains `plugins/wildduck/LICENSE`. Graph is marked `UNLICENSED` and publication-blocked because its upstream snapshot has no declared license.
- Imported standalone `CHANGELOG.md`, `CONTRIBUTORS.md`, and CI-badge metadata were removed because releases, attribution, and verification now happen at monorepo scope. Upstream provenance remains recorded in this file.
- Every workspace has a concise README using its TarakaMail package name, ESM examples, pnpm commands, plugin runtime ID where applicable, and a link to the repository-level license.
- Built-in plugins are async-imported and preloaded once at server startup. Hook execution, registration, ordering, and priority remain synchronous after preload; FILE/PACKAGE inheritance parents resolve asynchronously (see Native plugin loading).
- The app owns the complete built-in registry and injects it with `server.plugins.set_builtin_plugins()`. Core does not import that registry. Redis is the sole intentional core-to-plugin runtime dependency because outbound TLS already uses it.
- Local and installed plugins load through the same native dynamic import path as built-ins; CommonJS modules surface through Node interop. Configuration precedence and direct legacy Haraka-module mappings are preserved where a TarakaMail equivalent exists. External npm plugins continue to resolve their own dependencies.
- Superficial compatibility was removed alongside the sandbox: the deprecated[] legacy-name table and the historical config-id alias map (`log.syslog` → `syslog`, `dnsbl` → `dns-list`, and similar) were deleted, so unknown names now fail loudly with the standard loader error, skippable via `ignore_bad_plugins`, instead of silently substituting.
- User-facing branding follows TarakaMail: startup strings say TarakaMail, and daemon defaults were renamed to `/var/log/tarakamail.log` and `/var/run/tarakamail.pid`.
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
- Node's test runner must receive each test file directly while `test/setup.ts` is preloaded with `--import`. Dynamically importing all test files through a generated `test/run.ts` can allow suites to begin before later files finish registering and causes cancellations; do not recreate those runners.
- Greylist, known-senders, recipient-routes, karma, limit, and watch isolate their Redis keys in dedicated test databases and clean them between cases. Tests that mutate config must clone parsed objects because `@tarakamail/config` deliberately caches them.
- The LDAP package's default test command covers its service-independent behavior. `pnpm --filter @tarakamail/plugin-ldap test:integration` additionally expects an LDAP service on `127.0.0.1:3389` and is intentionally not disguised as a passing unit test when that service is absent.
- `modern-syslog` and `sqlite3` require approved native install scripts. Their entries, plus transitive native-package denials, are explicit in `pnpm-workspace.yaml` rather than silently executing every dependency build.

## Behavioral deviations and compatibility limits

- The agreed asynchronous boundary is at application/server startup while ESM plugins preload. No plugin hook API was made asynchronous.
- Pure ESM packages cannot be synchronously `require()`d by new consumers. Local and installed CommonJS plugins load through Node's CommonJS interop under native dynamic import, not through dual-publishing core packages.
- Named plugin exports are a snapshot of the original `exports.*` members. The default export remains the authoritative mutable compatibility object.
- The default inherited Haraka `config/plugins` still mentions optional ecosystem plugins. A minimal core server works with only included plugins (verified with `queue/discard`); explicitly configured missing plugins follow the established `Loading plugin ... failed: No plugin with this name found` loader path.
- An installed tarball consumer that tests all unpublished packages together must override internal names to the local tarballs. A normal release does not need this because all internal versions are published as a set.
- Deferred follow-ups: shipped `smtp.ini` template comments still mention `haraka.*` daemon paths; `HARAKA*`/`harakaTestDir` environment variables are unchanged; `@tarakamail/test-fixtures` still ships its own legacy VM-based plugin loader awaiting the same native-loading treatment.

## Deferred optional Haraka packages

`@haraka/ocsp` remains deferred and is not declared. The organization-wide plugin inventory was otherwise imported except for two non-runtime repositories: `haraka-plugin-template` is a package scaffold, and `plugin-ecsd`'s captured default branch is still the unchanged template implementation. Graph was imported for preservation and conversion, but remains publication-blocked until its license is clarified.

## Verification ledger

Verified with fnm Node 26.4.0 and pnpm 11.15.1 on 2026-07-21.

| Area | State | Evidence / notes |
| --- | --- | --- |
| Frozen installation | pass | `pnpm install --frozen-lockfile`; one root lockfile, no npm lockfile |
| Internal dependency and export audit | pass | all `@tarakamail/*` manifest edges use `workspace:^`; all conditional exports have required order |
| Typecheck | pass | recursive TypeScript 7 `tsc --noEmit` |
| Tests | pass | all 79 plugin commands plus the prior recursive suite; Redis-backed suites use a local service; LDAP service integration remains explicitly separate |
| Build and clean rebuild | pass | recursive unbuild + TypeScript declaration builds; root clean script uses `pnpm -r run clean` to avoid pnpm's built-in `clean` command |
| Live source | pass | app registry and core loader run under `@tarakamail/source` with all `dist` directories absent |
| Import extension validation | pass | extensionless source; `.js` relative specifiers in emitted JS and declarations |
| Native ESM source | pass | no synthetic `module`/`exports`, `__cjs*`, or switch-based mechanical translation wrappers remain |
| Loader compatibility | pass | built-in ESM, local/installed CommonJS, inheritance, config lookup, hook priority/order, missing-plugin error |
| Application | pass | 79-entry registry validates against `plugins/plugin-map.json`; every entry imports from live TypeScript source; prior CLI/install/server checks remain passing |
| Tarballs | pass | all 92 publishable workspaces covered: the original 43-package audit plus freshly packed tarballs for all 79 plugins; source, emitted ESM, declarations, assets, manifests, and licenses checked |
| `publint` | pass | strict validation for all 92 publishable workspaces, including all 79 current plugin packages |
| Are The Types Wrong | pass | all 92 publishable workspaces covered with the `esm-only` profile; all 79 current plugin tarballs were checked in this migration |
| Clean consumer | follow-up | original 43 passed; repeat the coordinated-release install with all 92 publishable workspaces before publication |
| Deferred packages | pass | `@haraka/ocsp`, the template scaffold, and template-only `plugin-ecsd` remain absent; Graph is present but publication-blocked |

## Future package/plugin checklist

1. Capture the upstream URL, default branch, exact commit SHA, original name/version, license, and date before editing.
2. Copy source, tests, required runtime assets, attribution, and license only. Omit Git history, CI, hooks, coverage, and release automation.
3. Choose `packages/<name>` for support/core objects or `plugins/<flattened-id>` for a plugin. Use `@tarakamail/<name>` or `@tarakamail/plugin-<name>`.
4. Add the workspace to this provenance table immediately and mark its test status accurately.
5. Replace internal Haraka dependency names with `@tarakamail/*` and `workspace:^`; leave ordinary third-party dependencies external.
6. Convert implementation and tests to native `.ts` ESM with real imports and export declarations. Preserve mutable default objects where compatibility requires them, and add `any`/casts instead of redesigning APIs.
7. Keep relative source imports extensionless. Add package exports with source/types/import/default ordering and include `src`, `dist`, `README.md`, and runtime assets in `files`. pnpm pack includes the repository-level `LICENSE` automatically.
8. For a plugin, expose named exports, add the exact runtime ID to `plugins/plugin-map.json` and the app registry, and test preload, register, hooks, inheritance, and config.
   Run `node tools/sync-plugin-registry.mjs` after editing the map and `node tools/sync-plugin-registry.mjs --check` in validation.
9. Check all `import.meta.url` paths from both source and built layouts. Test any executable or worker path from an installed tarball.
10. Run package typecheck/tests after migration, then recursive frozen install/typecheck/test/clean/build/import validation.
11. Pack the package and test emitted ESM, declarations, assets, executable bits, `publint --strict`, and Are The Types Wrong. For unpublished internal packages, test all tarballs together with local overrides.
12. Record new caveats, environmental requirements, deviations, failures, and deferred dependencies here before considering the migration complete.

`tools/import-haraka-plugins.mjs <snapshot-root>` is a repeatable snapshot scaffold, not a substitute for the compatibility pass. It copies the selected repositories, performs the mechanical first conversion, creates source-preloaded test commands, and retains non-MIT licenses. After running it, review dynamic `require()` boundaries, mutable exports, inheritance aliases, cached configuration, service-backed tests, runtime asset paths, and native dependency install policy package by package.

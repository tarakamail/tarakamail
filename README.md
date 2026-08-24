# TarakaMail

TarakaMail is a TypeScript, pure-ESM SMTP server based on Haraka. The repository is a pnpm monorepo containing the server runtime, reusable support libraries, the command-line application, and built-in plugins.

The implementation currently stays close to upstream Haraka while the TypeScript migration is completed. Compatibility decisions, upstream provenance, and known migration caveats are documented in [MIGRATING.md](./MIGRATING.md).

## Requirements

- Node.js 26.4.0, managed through [fnm](https://github.com/Schniz/fnm)
- pnpm 11.15.1 (pinned via `packageManager`)

```sh
eval "$(fnm env)"
fnm use 26.4.0
node "$HOME/.cache/node/corepack/v1/pnpm/11.15.1/bin/pnpm.cjs" install --frozen-lockfile
```

> Do not call the bare `pnpm` shim under Node 26: corepack's launcher breaks there with
> `ERR_VM_DYNAMIC_IMPORT_CALLBACK_MISSING`. Invoke pnpm directly from the corepack cache as shown
> above, and pass `--config.verify-deps-before-run=false` to script-driven installs so pnpm never
> spawns that broken shim for dependency-status checks.

## Workspace layout

| Path | Purpose |
| --- | --- |
| `packages/core` | SMTP server, connections, transactions, outbound delivery, TLS, logging, and plugin loading |
| `packages/tarakamail` | CLI, installation scaffolding, application startup, and built-in plugin registry |
| `packages/*` | Reusable support libraries and private test fixtures |
| `plugins/*` | 80 individually publishable built-in and Haraka ecosystem plugins |

Published support packages use the `@tarakamail/*` scope. Plugins use names such as `@tarakamail/plugin-tarpit` and `@tarakamail/plugin-spf`, while configuration continues to use compatibility runtime IDs such as `tarpit`, `auth/flat_file`, `queue/smtp_forward`, and `helo.checks`. The complete map and upstream provenance are recorded in [MIGRATING.md](./MIGRATING.md).

## Development

Set up the shell once per session:

```sh
eval "$(fnm env)" && fnm use 26.4.0
```

Verified working commands (run from the repository root; `PNPM` below is
`node "$HOME/.cache/node/corepack/v1/pnpm/11.15.1/bin/pnpm.cjs"`):

```sh
# install / lockfile maintenance
$PNPM install --frozen-lockfile --config.verify-deps-before-run=false
$PNPM install --config.verify-deps-before-run=false   # after changing dependencies

# checks and tests
node tools/check-imports.mjs
node tools/sync-plugin-registry.mjs --check
node_modules/.bin/vitest run --config vitest.config.ts                       # everything
node_modules/.bin/vitest run --config vitest.config.ts --project tarakamail  # one project

# typecheck a package
node_modules/.bin/tsc --noEmit -p packages/config/tsconfig.json

# build one package (unbuild + declaration emit + declaration rewriting)
cd packages/config && ../../node_modules/.bin/unbuild \
  && ../../node_modules/.bin/tsc -p tsconfig.build.json \
  && node ../../tools/rewrite-declarations.mjs dist

# workspace scripts through pnpm (keep pnpm flags before --filter/script)
$PNPM --config.verify-deps-before-run=false -r --if-present typecheck
$PNPM --config.verify-deps-before-run=false --filter @tarakamail/config typecheck
```

Native modules are compiled during `pnpm install` for the active Node ABI (`allowBuilds` in
`pnpm-workspace.yaml`: esbuild, workerd, sqlite3, modern-syslog build; the rest are blocked). If a
native module was built against a different Node major (error mentioning `NODE_MODULE_VERSION`),
rebuild it for the active Node:

```sh
$PNPM rebuild modern-syslog --config.verify-deps-before-run=false
```

Source files use extensionless relative imports. Development resolves workspace packages directly to TypeScript through the `@tarakamail/source` export condition. Builds produce unbundled ESM, declarations, and `.js`-suffixed relative imports.

## Command line

The application package provides both `tarakamail` and the compatibility `haraka` executable.

```sh
tarakamail --version
tarakamail --list
tarakamail --install ./mail-server
tarakamail -c ./mail-server
```

## License

The repository is MIT. The repository-level [LICENSE](./LICENSE) consolidates notices from MIT-licensed upstream projects. `@tarakamail/plugin-wildduck` retains its upstream EUPL-1.1+ license, and `@tarakamail/plugin-graph` must not be published until its upstream license is clarified.

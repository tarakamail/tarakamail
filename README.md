# TarakaMail

TarakaMail is a TypeScript, pure-ESM SMTP server based on Haraka. The repository is a pnpm monorepo containing the server runtime, reusable support libraries, the command-line application, and built-in plugins.

The implementation currently stays close to upstream Haraka while the TypeScript migration is completed. Compatibility decisions, upstream provenance, and known migration caveats are documented in [MIGRATING.md](./MIGRATING.md).

## Requirements

- Node.js 26.4.0, managed through [fnm](https://github.com/Schniz/fnm)
- pnpm 11.15.1

```sh
fnm use
corepack enable
pnpm install --frozen-lockfile
```

## Workspace layout

| Path | Purpose |
| --- | --- |
| `packages/core` | SMTP server, connections, transactions, outbound delivery, TLS, logging, and plugin loading |
| `packages/tarakamail` | CLI, installation scaffolding, application startup, and built-in plugin registry |
| `packages/*` | Reusable support libraries and private test fixtures |
| `plugins/*` | 79 individually publishable built-in and Haraka ecosystem plugins |

Published support packages use the `@tarakamail/*` scope. Plugins use names such as `@tarakamail/plugin-tarpit` and `@tarakamail/plugin-spf`, while configuration continues to use compatibility runtime IDs such as `tarpit`, `auth/flat_file`, `queue/smtp_forward`, and `helo.checks`. The complete map and upstream provenance are recorded in [MIGRATING.md](./MIGRATING.md).

## Development

```sh
pnpm typecheck
pnpm test
pnpm build
pnpm clean
```

Run a command for one workspace with pnpm filtering:

```sh
pnpm --filter @tarakamail/core test
pnpm --filter @tarakamail/plugin-tarpit build
pnpm --filter tarakamail test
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

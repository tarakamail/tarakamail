# @tarakamail/core

TarakaMail SMTP server, connection, transaction, outbound, TLS, logging, and plugin runtime.

Install it with `pnpm add @tarakamail/core`.

## Usage

```ts
import Connection from '@tarakamail/core/connection'
```

## Development

From the repository root:

```sh
pnpm --filter @tarakamail/core typecheck
pnpm --filter @tarakamail/core test
pnpm --filter @tarakamail/core build
```

Source lives in [`packages/core`](../../packages/core). Migration and compatibility notes are maintained in [`MIGRATING.md`](../../MIGRATING.md).

## License

MIT. See the repository-level [`LICENSE`](../../LICENSE).

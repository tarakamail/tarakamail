# @tarakamail/dsn

RFC-compliant SMTP delivery-status notification helpers for TarakaMail.

Install it with `pnpm add @tarakamail/dsn`.

## Usage

```ts
import DSN from '@tarakamail/dsn'

const error = DSN.no_such_user()
```

## Development

From the repository root:

```sh
pnpm --filter @tarakamail/dsn typecheck
pnpm --filter @tarakamail/dsn test
pnpm --filter @tarakamail/dsn build
```

Source lives in [`packages/dsn`](../../packages/dsn). Migration and compatibility notes are maintained in [`MIGRATING.md`](../../MIGRATING.md).

## License

MIT. See the repository-level [`LICENSE`](../../LICENSE).

# @tarakamail/email-address

Email address parser and validator for SMTP envelopes and message headers.

Install it with `pnpm add @tarakamail/email-address`.

## Usage

```ts
import { Address, parseEnvelope } from '@tarakamail/email-address'

const address = parseEnvelope('<user@example.com>')
```

## Development

From the repository root:

```sh
pnpm --filter @tarakamail/email-address typecheck
pnpm --filter @tarakamail/email-address test
pnpm --filter @tarakamail/email-address build
```

Source lives in [`packages/email-address`](../../packages/email-address). Migration and compatibility notes are maintained in [`MIGRATING.md`](../../MIGRATING.md).

## License

MIT. See the repository-level [`LICENSE`](../../LICENSE).

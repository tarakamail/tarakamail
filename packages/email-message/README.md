# @tarakamail/email-message

RFC 5322 header and MIME body parsing primitives for TarakaMail.

Install it with `pnpm add @tarakamail/email-message`.

## Usage

```ts
import { Body, Header } from '@tarakamail/email-message'
```

## Development

From the repository root:

```sh
pnpm --filter @tarakamail/email-message typecheck
pnpm --filter @tarakamail/email-message test
pnpm --filter @tarakamail/email-message build
```

Source lives in [`packages/email-message`](../../packages/email-message). Migration and compatibility notes are maintained in [`MIGRATING.md`](../../MIGRATING.md).

## License

MIT. See the repository-level [`LICENSE`](../../LICENSE).

# @tarakamail/tld

Public-suffix and organizational-domain utilities for TarakaMail.

Install it with `pnpm add @tarakamail/tld`.

## Usage

```ts
import { get_organizational_domain } from '@tarakamail/tld'

const domain = get_organizational_domain('mail.example.com')
```

## Development

From the repository root:

```sh
pnpm --filter @tarakamail/tld typecheck
pnpm --filter @tarakamail/tld test
pnpm --filter @tarakamail/tld build
```

Source lives in [`packages/tld`](../../packages/tld). Migration and compatibility notes are maintained in [`MIGRATING.md`](../../MIGRATING.md).

## License

MIT. See the repository-level [`LICENSE`](../../LICENSE).

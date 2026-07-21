# @tarakamail/constants

SMTP hook results and connection-state constants used by TarakaMail.

Install it with `pnpm add @tarakamail/constants`.

## Usage

```ts
import { DENY, OK } from '@tarakamail/constants'
```

## Development

From the repository root:

```sh
pnpm --filter @tarakamail/constants typecheck
pnpm --filter @tarakamail/constants test
pnpm --filter @tarakamail/constants build
```

Source lives in [`packages/constants`](../../packages/constants). Migration and compatibility notes are maintained in [`MIGRATING.md`](../../MIGRATING.md).

## License

MIT. See the repository-level [`LICENSE`](../../LICENSE).

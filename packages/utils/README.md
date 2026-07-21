# @tarakamail/utils

General-purpose utilities shared by TarakaMail packages.

Install it with `pnpm add @tarakamail/utils`.

## Usage

```ts
import utils from '@tarakamail/utils'

const id = utils.uuid()
```

## Development

From the repository root:

```sh
pnpm --filter @tarakamail/utils typecheck
pnpm --filter @tarakamail/utils test
pnpm --filter @tarakamail/utils build
```

Source lives in [`packages/utils`](../../packages/utils). Migration and compatibility notes are maintained in [`MIGRATING.md`](../../MIGRATING.md).

## License

MIT. See the repository-level [`LICENSE`](../../LICENSE).

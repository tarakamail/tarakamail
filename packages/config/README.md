# @tarakamail/config

Configuration loading, parsing, overrides, and file watching for TarakaMail.

Install it with `pnpm add @tarakamail/config`.

## Usage

```ts
import config from '@tarakamail/config'

const smtp = config.get('smtp.ini')
```

## Development

From the repository root:

```sh
pnpm --filter @tarakamail/config typecheck
pnpm --filter @tarakamail/config test
pnpm --filter @tarakamail/config build
```

Source lives in [`packages/config`](../../packages/config). Migration and compatibility notes are maintained in [`MIGRATING.md`](../../MIGRATING.md).

## License

MIT. See the repository-level [`LICENSE`](../../LICENSE).

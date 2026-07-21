# @tarakamail/notes

Nested connection and transaction note storage for TarakaMail.

Install it with `pnpm add @tarakamail/notes`.

## Usage

```ts
import Notes from '@tarakamail/notes'

const notes = new Notes()
notes.set('queue.wants', 'smtp_forward')
```

## Development

From the repository root:

```sh
pnpm --filter @tarakamail/notes typecheck
pnpm --filter @tarakamail/notes test
pnpm --filter @tarakamail/notes build
```

Source lives in [`packages/notes`](../../packages/notes). Migration and compatibility notes are maintained in [`MIGRATING.md`](../../MIGRATING.md).

## License

MIT. See the repository-level [`LICENSE`](../../LICENSE).

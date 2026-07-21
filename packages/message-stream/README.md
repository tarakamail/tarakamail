# @tarakamail/message-stream

SMTP message buffering, disk spooling, and replay streams.

Install it with `pnpm add @tarakamail/message-stream`.

## Usage

```ts
import MessageStream from '@tarakamail/message-stream'

const message = new MessageStream(config, id)
```

## Development

From the repository root:

```sh
pnpm --filter @tarakamail/message-stream typecheck
pnpm --filter @tarakamail/message-stream test
pnpm --filter @tarakamail/message-stream build
```

Source lives in [`packages/message-stream`](../../packages/message-stream). Migration and compatibility notes are maintained in [`MIGRATING.md`](../../MIGRATING.md).

## License

MIT. See the repository-level [`LICENSE`](../../LICENSE).

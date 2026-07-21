# @tarakamail/plugin-queue-qmail-queue

TarakaMail built-in queue-qmail-queue plugin. Its compatibility runtime ID is `queue/qmail-queue`.

## Enable

Add the runtime ID to the installation's `config/plugins` file:

```text
queue/qmail-queue
```

The package is pure ESM. Programmatic consumers can import its mutable default plugin object or its named hook functions:

```ts
import plugin from '@tarakamail/plugin-queue-qmail-queue'
```

## Development

From the repository root:

```sh
pnpm --filter @tarakamail/plugin-queue-qmail-queue typecheck
pnpm --filter @tarakamail/plugin-queue-qmail-queue test
pnpm --filter @tarakamail/plugin-queue-qmail-queue build
```

Source lives in [`plugins/queue-qmail-queue`](../../plugins/queue-qmail-queue). Runtime ID mappings are defined in [`plugins/plugin-map.json`](../plugin-map.json).

## License

MIT. See the repository-level [`LICENSE`](../../LICENSE).

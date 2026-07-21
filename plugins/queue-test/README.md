# @tarakamail/plugin-queue-test

TarakaMail built-in queue-test plugin. Its compatibility runtime ID is `queue/test`.

## Enable

Add the runtime ID to the installation's `config/plugins` file:

```text
queue/test
```

The package is pure ESM. Programmatic consumers can import its mutable default plugin object or its named hook functions:

```ts
import plugin from '@tarakamail/plugin-queue-test'
```

## Development

From the repository root:

```sh
pnpm --filter @tarakamail/plugin-queue-test typecheck
pnpm --filter @tarakamail/plugin-queue-test test
pnpm --filter @tarakamail/plugin-queue-test build
```

Source lives in [`plugins/queue-test`](../../plugins/queue-test). Runtime ID mappings are defined in [`plugins/plugin-map.json`](../plugin-map.json).

## License

MIT. See the repository-level [`LICENSE`](../../LICENSE).

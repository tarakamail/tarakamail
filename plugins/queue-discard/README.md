# @tarakamail/plugin-queue-discard

TarakaMail built-in queue-discard plugin. Its compatibility runtime ID is `queue/discard`.

## Enable

Add the runtime ID to the installation's `config/plugins` file:

```text
queue/discard
```

The package is pure ESM. Programmatic consumers can import its mutable default plugin object or its named hook functions:

```ts
import plugin from '@tarakamail/plugin-queue-discard'
```

## Development

From the repository root:

```sh
pnpm --filter @tarakamail/plugin-queue-discard typecheck
pnpm --filter @tarakamail/plugin-queue-discard test
pnpm --filter @tarakamail/plugin-queue-discard build
```

Source lives in [`plugins/queue-discard`](../../plugins/queue-discard). Runtime ID mappings are defined in [`plugins/plugin-map.json`](../plugin-map.json).

## License

MIT. See the repository-level [`LICENSE`](../../LICENSE).

# @tarakamail/plugin-queue-deliver

TarakaMail built-in queue-deliver plugin. Its compatibility runtime ID is `queue/deliver`.

## Enable

Add the runtime ID to the installation's `config/plugins` file:

```text
queue/deliver
```

The package is pure ESM. Programmatic consumers can import its mutable default plugin object or its named hook functions:

```ts
import plugin from '@tarakamail/plugin-queue-deliver'
```

## Development

From the repository root:

```sh
pnpm --filter @tarakamail/plugin-queue-deliver typecheck
pnpm --filter @tarakamail/plugin-queue-deliver test
pnpm --filter @tarakamail/plugin-queue-deliver build
```

Source lives in [`plugins/queue-deliver`](../../plugins/queue-deliver). Runtime ID mappings are defined in [`plugins/plugin-map.json`](../plugin-map.json).

## License

MIT. See the repository-level [`LICENSE`](../../LICENSE).

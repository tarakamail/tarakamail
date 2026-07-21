# @tarakamail/plugin-queue-lmtp

TarakaMail built-in queue-lmtp plugin. Its compatibility runtime ID is `queue/lmtp`.

## Enable

Add the runtime ID to the installation's `config/plugins` file:

```text
queue/lmtp
```

The package is pure ESM. Programmatic consumers can import its mutable default plugin object or its named hook functions:

```ts
import plugin from '@tarakamail/plugin-queue-lmtp'
```

## Development

From the repository root:

```sh
pnpm --filter @tarakamail/plugin-queue-lmtp typecheck
pnpm --filter @tarakamail/plugin-queue-lmtp test
pnpm --filter @tarakamail/plugin-queue-lmtp build
```

Source lives in [`plugins/queue-lmtp`](../../plugins/queue-lmtp). Runtime ID mappings are defined in [`plugins/plugin-map.json`](../plugin-map.json).

## License

MIT. See the repository-level [`LICENSE`](../../LICENSE).

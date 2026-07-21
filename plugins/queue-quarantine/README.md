# @tarakamail/plugin-queue-quarantine

TarakaMail built-in queue-quarantine plugin. Its compatibility runtime ID is `queue/quarantine`.

## Enable

Add the runtime ID to the installation's `config/plugins` file:

```text
queue/quarantine
```

The package is pure ESM. Programmatic consumers can import its mutable default plugin object or its named hook functions:

```ts
import plugin from '@tarakamail/plugin-queue-quarantine'
```

## Development

From the repository root:

```sh
pnpm --filter @tarakamail/plugin-queue-quarantine typecheck
pnpm --filter @tarakamail/plugin-queue-quarantine test
pnpm --filter @tarakamail/plugin-queue-quarantine build
```

Source lives in [`plugins/queue-quarantine`](../../plugins/queue-quarantine). Runtime ID mappings are defined in [`plugins/plugin-map.json`](../plugin-map.json).

## License

MIT. See the repository-level [`LICENSE`](../../LICENSE).

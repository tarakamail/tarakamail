# @tarakamail/plugin-queue-smtp-bridge

TarakaMail built-in queue-smtp-bridge plugin. Its compatibility runtime ID is `queue/smtp_bridge`.

## Enable

Add the runtime ID to the installation's `config/plugins` file:

```text
queue/smtp_bridge
```

The package is pure ESM. Programmatic consumers can import its mutable default plugin object or its named hook functions:

```ts
import plugin from '@tarakamail/plugin-queue-smtp-bridge'
```

## Development

From the repository root:

```sh
pnpm --filter @tarakamail/plugin-queue-smtp-bridge typecheck
pnpm --filter @tarakamail/plugin-queue-smtp-bridge test
pnpm --filter @tarakamail/plugin-queue-smtp-bridge build
```

Source lives in [`plugins/queue-smtp-bridge`](../../plugins/queue-smtp-bridge). Runtime ID mappings are defined in [`plugins/plugin-map.json`](../plugin-map.json).

## License

MIT. See the repository-level [`LICENSE`](../../LICENSE).

# @tarakamail/plugin-queue-smtp-forward

TarakaMail built-in queue-smtp-forward plugin. Its compatibility runtime ID is `queue/smtp_forward`.

## Enable

Add the runtime ID to the installation's `config/plugins` file:

```text
queue/smtp_forward
```

The package is pure ESM. Programmatic consumers can import its mutable default plugin object or its named hook functions:

```ts
import plugin from '@tarakamail/plugin-queue-smtp-forward'
```

## Development

From the repository root:

```sh
pnpm --filter @tarakamail/plugin-queue-smtp-forward typecheck
pnpm --filter @tarakamail/plugin-queue-smtp-forward test
pnpm --filter @tarakamail/plugin-queue-smtp-forward build
```

Source lives in [`plugins/queue-smtp-forward`](../../plugins/queue-smtp-forward). Runtime ID mappings are defined in [`plugins/plugin-map.json`](../plugin-map.json).

## License

MIT. See the repository-level [`LICENSE`](../../LICENSE).

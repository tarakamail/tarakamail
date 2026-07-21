# @tarakamail/plugin-queue-smtp-proxy

TarakaMail built-in queue-smtp-proxy plugin. Its compatibility runtime ID is `queue/smtp_proxy`.

## Enable

Add the runtime ID to the installation's `config/plugins` file:

```text
queue/smtp_proxy
```

The package is pure ESM. Programmatic consumers can import its mutable default plugin object or its named hook functions:

```ts
import plugin from '@tarakamail/plugin-queue-smtp-proxy'
```

## Development

From the repository root:

```sh
pnpm --filter @tarakamail/plugin-queue-smtp-proxy typecheck
pnpm --filter @tarakamail/plugin-queue-smtp-proxy test
pnpm --filter @tarakamail/plugin-queue-smtp-proxy build
```

Source lives in [`plugins/queue-smtp-proxy`](../../plugins/queue-smtp-proxy). Runtime ID mappings are defined in [`plugins/plugin-map.json`](../plugin-map.json).

## License

MIT. See the repository-level [`LICENSE`](../../LICENSE).

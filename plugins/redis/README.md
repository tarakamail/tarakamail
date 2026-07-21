# @tarakamail/plugin-redis

TarakaMail built-in Redis integration plugin. Its compatibility runtime ID is `redis`.

## Enable

Add the runtime ID to the installation's `config/plugins` file:

```text
redis
```

The package is pure ESM. Programmatic consumers can import its mutable default plugin object or its named hook functions:

```ts
import plugin from '@tarakamail/plugin-redis'
```

## Development

From the repository root:

```sh
pnpm --filter @tarakamail/plugin-redis typecheck
pnpm --filter @tarakamail/plugin-redis test
pnpm --filter @tarakamail/plugin-redis build
```

Source lives in [`plugins/redis`](../../plugins/redis). Runtime ID mappings are defined in [`plugins/plugin-map.json`](../plugin-map.json).

## License

MIT. See the repository-level [`LICENSE`](../../LICENSE).

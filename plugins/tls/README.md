# @tarakamail/plugin-tls

TarakaMail built-in tls plugin. Its compatibility runtime ID is `tls`.

## Enable

Add the runtime ID to the installation's `config/plugins` file:

```text
tls
```

The package is pure ESM. Programmatic consumers can import its mutable default plugin object or its named hook functions:

```ts
import plugin from '@tarakamail/plugin-tls'
```

## Development

From the repository root:

```sh
pnpm --filter @tarakamail/plugin-tls typecheck
pnpm --filter @tarakamail/plugin-tls test
pnpm --filter @tarakamail/plugin-tls build
```

Source lives in [`plugins/tls`](../../plugins/tls). Runtime ID mappings are defined in [`plugins/plugin-map.json`](../plugin-map.json).

## License

MIT. See the repository-level [`LICENSE`](../../LICENSE).

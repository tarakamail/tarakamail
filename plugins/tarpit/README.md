# @tarakamail/plugin-tarpit

TarakaMail built-in tarpit plugin. Its compatibility runtime ID is `tarpit`.

## Enable

Add the runtime ID to the installation's `config/plugins` file:

```text
tarpit
```

The package is pure ESM. Programmatic consumers can import its mutable default plugin object or its named hook functions:

```ts
import plugin from '@tarakamail/plugin-tarpit'
```

## Development

From the repository root:

```sh
pnpm --filter @tarakamail/plugin-tarpit typecheck
pnpm --filter @tarakamail/plugin-tarpit test
pnpm --filter @tarakamail/plugin-tarpit build
```

Source lives in [`plugins/tarpit`](../../plugins/tarpit). Runtime ID mappings are defined in [`plugins/plugin-map.json`](../plugin-map.json).

## License

MIT. See the repository-level [`LICENSE`](../../LICENSE).

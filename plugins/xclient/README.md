# @tarakamail/plugin-xclient

TarakaMail built-in xclient plugin. Its compatibility runtime ID is `xclient`.

## Enable

Add the runtime ID to the installation's `config/plugins` file:

```text
xclient
```

The package is pure ESM. Programmatic consumers can import its mutable default plugin object or its named hook functions:

```ts
import plugin from '@tarakamail/plugin-xclient'
```

## Development

From the repository root:

```sh
pnpm --filter @tarakamail/plugin-xclient typecheck
pnpm --filter @tarakamail/plugin-xclient test
pnpm --filter @tarakamail/plugin-xclient build
```

Source lives in [`plugins/xclient`](../../plugins/xclient). Runtime ID mappings are defined in [`plugins/plugin-map.json`](../plugin-map.json).

## License

MIT. See the repository-level [`LICENSE`](../../LICENSE).

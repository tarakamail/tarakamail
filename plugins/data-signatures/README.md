# @tarakamail/plugin-data-signatures

TarakaMail built-in data-signatures plugin. Its compatibility runtime ID is `data.signatures`.

## Enable

Add the runtime ID to the installation's `config/plugins` file:

```text
data.signatures
```

The package is pure ESM. Programmatic consumers can import its mutable default plugin object or its named hook functions:

```ts
import plugin from '@tarakamail/plugin-data-signatures'
```

## Development

From the repository root:

```sh
pnpm --filter @tarakamail/plugin-data-signatures typecheck
pnpm --filter @tarakamail/plugin-data-signatures test
pnpm --filter @tarakamail/plugin-data-signatures build
```

Source lives in [`plugins/data-signatures`](../../plugins/data-signatures). Runtime ID mappings are defined in [`plugins/plugin-map.json`](../plugin-map.json).

## License

MIT. See the repository-level [`LICENSE`](../../LICENSE).

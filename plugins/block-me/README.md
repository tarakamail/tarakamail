# @tarakamail/plugin-block-me

TarakaMail built-in block-me plugin. Its compatibility runtime ID is `block_me`.

## Enable

Add the runtime ID to the installation's `config/plugins` file:

```text
block_me
```

The package is pure ESM. Programmatic consumers can import its mutable default plugin object or its named hook functions:

```ts
import plugin from '@tarakamail/plugin-block-me'
```

## Development

From the repository root:

```sh
pnpm --filter @tarakamail/plugin-block-me typecheck
pnpm --filter @tarakamail/plugin-block-me test
pnpm --filter @tarakamail/plugin-block-me build
```

Source lives in [`plugins/block-me`](../../plugins/block-me). Runtime ID mappings are defined in [`plugins/plugin-map.json`](../plugin-map.json).

## License

MIT. See the repository-level [`LICENSE`](../../LICENSE).

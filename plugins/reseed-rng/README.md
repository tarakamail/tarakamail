# @tarakamail/plugin-reseed-rng

TarakaMail built-in reseed-rng plugin. Its compatibility runtime ID is `reseed_rng`.

## Enable

Add the runtime ID to the installation's `config/plugins` file:

```text
reseed_rng
```

The package is pure ESM. Programmatic consumers can import its mutable default plugin object or its named hook functions:

```ts
import plugin from '@tarakamail/plugin-reseed-rng'
```

## Development

From the repository root:

```sh
pnpm --filter @tarakamail/plugin-reseed-rng typecheck
pnpm --filter @tarakamail/plugin-reseed-rng test
pnpm --filter @tarakamail/plugin-reseed-rng build
```

Source lives in [`plugins/reseed-rng`](../../plugins/reseed-rng). Runtime ID mappings are defined in [`plugins/plugin-map.json`](../plugin-map.json).

## License

MIT. See the repository-level [`LICENSE`](../../LICENSE).

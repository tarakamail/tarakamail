# @tarakamail/plugin-profile

TarakaMail built-in profile plugin. Its compatibility runtime ID is `profile`.

## Enable

Add the runtime ID to the installation's `config/plugins` file:

```text
profile
```

The package is pure ESM. Programmatic consumers can import its mutable default plugin object or its named hook functions:

```ts
import plugin from '@tarakamail/plugin-profile'
```

## Development

From the repository root:

```sh
pnpm --filter @tarakamail/plugin-profile typecheck
pnpm --filter @tarakamail/plugin-profile test
pnpm --filter @tarakamail/plugin-profile build
```

Source lives in [`plugins/profile`](../../plugins/profile). Runtime ID mappings are defined in [`plugins/plugin-map.json`](../plugin-map.json).

## License

MIT. See the repository-level [`LICENSE`](../../LICENSE).

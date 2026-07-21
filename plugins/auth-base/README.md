# @tarakamail/plugin-auth-base

TarakaMail built-in auth-base plugin. Its compatibility runtime ID is `auth/auth_base`.

## Enable

Add the runtime ID to the installation's `config/plugins` file:

```text
auth/auth_base
```

The package is pure ESM. Programmatic consumers can import its mutable default plugin object or its named hook functions:

```ts
import plugin from '@tarakamail/plugin-auth-base'
```

## Development

From the repository root:

```sh
pnpm --filter @tarakamail/plugin-auth-base typecheck
pnpm --filter @tarakamail/plugin-auth-base test
pnpm --filter @tarakamail/plugin-auth-base build
```

Source lives in [`plugins/auth-base`](../../plugins/auth-base). Runtime ID mappings are defined in [`plugins/plugin-map.json`](../plugin-map.json).

## License

MIT. See the repository-level [`LICENSE`](../../LICENSE).

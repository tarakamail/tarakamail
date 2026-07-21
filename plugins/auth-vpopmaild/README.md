# @tarakamail/plugin-auth-vpopmaild

TarakaMail built-in auth-vpopmaild plugin. Its compatibility runtime ID is `auth/auth_vpopmaild`.

## Enable

Add the runtime ID to the installation's `config/plugins` file:

```text
auth/auth_vpopmaild
```

The package is pure ESM. Programmatic consumers can import its mutable default plugin object or its named hook functions:

```ts
import plugin from '@tarakamail/plugin-auth-vpopmaild'
```

## Development

From the repository root:

```sh
pnpm --filter @tarakamail/plugin-auth-vpopmaild typecheck
pnpm --filter @tarakamail/plugin-auth-vpopmaild test
pnpm --filter @tarakamail/plugin-auth-vpopmaild build
```

Source lives in [`plugins/auth-vpopmaild`](../../plugins/auth-vpopmaild). Runtime ID mappings are defined in [`plugins/plugin-map.json`](../plugin-map.json).

## License

MIT. See the repository-level [`LICENSE`](../../LICENSE).

# @tarakamail/plugin-auth-bridge

TarakaMail built-in auth-bridge plugin. Its compatibility runtime ID is `auth/auth_bridge`.

## Enable

Add the runtime ID to the installation's `config/plugins` file:

```text
auth/auth_bridge
```

The package is pure ESM. Programmatic consumers can import its mutable default plugin object or its named hook functions:

```ts
import plugin from '@tarakamail/plugin-auth-bridge'
```

## Development

From the repository root:

```sh
pnpm --filter @tarakamail/plugin-auth-bridge typecheck
pnpm --filter @tarakamail/plugin-auth-bridge test
pnpm --filter @tarakamail/plugin-auth-bridge build
```

Source lives in [`plugins/auth-bridge`](../../plugins/auth-bridge). Runtime ID mappings are defined in [`plugins/plugin-map.json`](../plugin-map.json).

## License

MIT. See the repository-level [`LICENSE`](../../LICENSE).

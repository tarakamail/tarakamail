# @tarakamail/plugin-auth-proxy

TarakaMail built-in auth-proxy plugin. Its compatibility runtime ID is `auth/auth_proxy`.

## Enable

Add the runtime ID to the installation's `config/plugins` file:

```text
auth/auth_proxy
```

The package is pure ESM. Programmatic consumers can import its mutable default plugin object or its named hook functions:

```ts
import plugin from '@tarakamail/plugin-auth-proxy'
```

## Development

From the repository root:

```sh
pnpm --filter @tarakamail/plugin-auth-proxy typecheck
pnpm --filter @tarakamail/plugin-auth-proxy test
pnpm --filter @tarakamail/plugin-auth-proxy build
```

Source lives in [`plugins/auth-proxy`](../../plugins/auth-proxy). Runtime ID mappings are defined in [`plugins/plugin-map.json`](../plugin-map.json).

## License

MIT. See the repository-level [`LICENSE`](../../LICENSE).

# @tarakamail/plugin-auth-flat-file

TarakaMail built-in auth-flat-file plugin. Its compatibility runtime ID is `auth/flat_file`.

## Enable

Add the runtime ID to the installation's `config/plugins` file:

```text
auth/flat_file
```

The package is pure ESM. Programmatic consumers can import its mutable default plugin object or its named hook functions:

```ts
import plugin from '@tarakamail/plugin-auth-flat-file'
```

## Development

From the repository root:

```sh
pnpm --filter @tarakamail/plugin-auth-flat-file typecheck
pnpm --filter @tarakamail/plugin-auth-flat-file test
pnpm --filter @tarakamail/plugin-auth-flat-file build
```

Source lives in [`plugins/auth-flat-file`](../../plugins/auth-flat-file). Runtime ID mappings are defined in [`plugins/plugin-map.json`](../plugin-map.json).

## License

MIT. See the repository-level [`LICENSE`](../../LICENSE).

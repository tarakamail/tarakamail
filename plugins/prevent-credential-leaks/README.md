# @tarakamail/plugin-prevent-credential-leaks

TarakaMail built-in prevent-credential-leaks plugin. Its compatibility runtime ID is `prevent_credential_leaks`.

## Enable

Add the runtime ID to the installation's `config/plugins` file:

```text
prevent_credential_leaks
```

The package is pure ESM. Programmatic consumers can import its mutable default plugin object or its named hook functions:

```ts
import plugin from '@tarakamail/plugin-prevent-credential-leaks'
```

## Development

From the repository root:

```sh
pnpm --filter @tarakamail/plugin-prevent-credential-leaks typecheck
pnpm --filter @tarakamail/plugin-prevent-credential-leaks test
pnpm --filter @tarakamail/plugin-prevent-credential-leaks build
```

Source lives in [`plugins/prevent-credential-leaks`](../../plugins/prevent-credential-leaks). Runtime ID mappings are defined in [`plugins/plugin-map.json`](../plugin-map.json).

## License

MIT. See the repository-level [`LICENSE`](../../LICENSE).

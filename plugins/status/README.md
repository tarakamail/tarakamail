# @tarakamail/plugin-status

TarakaMail built-in status plugin. Its compatibility runtime ID is `status`.

## Enable

Add the runtime ID to the installation's `config/plugins` file:

```text
status
```

The package is pure ESM. Programmatic consumers can import its mutable default plugin object or its named hook functions:

```ts
import plugin from '@tarakamail/plugin-status'
```

## Development

From the repository root:

```sh
pnpm --filter @tarakamail/plugin-status typecheck
pnpm --filter @tarakamail/plugin-status test
pnpm --filter @tarakamail/plugin-status build
```

Source lives in [`plugins/status`](../../plugins/status). Runtime ID mappings are defined in [`plugins/plugin-map.json`](../plugin-map.json).

## License

MIT. See the repository-level [`LICENSE`](../../LICENSE).

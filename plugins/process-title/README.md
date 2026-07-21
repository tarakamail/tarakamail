# @tarakamail/plugin-process-title

TarakaMail built-in process-title plugin. Its compatibility runtime ID is `process_title`.

## Enable

Add the runtime ID to the installation's `config/plugins` file:

```text
process_title
```

The package is pure ESM. Programmatic consumers can import its mutable default plugin object or its named hook functions:

```ts
import plugin from '@tarakamail/plugin-process-title'
```

## Development

From the repository root:

```sh
pnpm --filter @tarakamail/plugin-process-title typecheck
pnpm --filter @tarakamail/plugin-process-title test
pnpm --filter @tarakamail/plugin-process-title build
```

Source lives in [`plugins/process-title`](../../plugins/process-title). Runtime ID mappings are defined in [`plugins/plugin-map.json`](../plugin-map.json).

## License

MIT. See the repository-level [`LICENSE`](../../LICENSE).

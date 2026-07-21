# @tarakamail/plugin-toobusy

TarakaMail built-in toobusy plugin. Its compatibility runtime ID is `toobusy`.

## Enable

Add the runtime ID to the installation's `config/plugins` file:

```text
toobusy
```

The package is pure ESM. Programmatic consumers can import its mutable default plugin object or its named hook functions:

```ts
import plugin from '@tarakamail/plugin-toobusy'
```

## Development

From the repository root:

```sh
pnpm --filter @tarakamail/plugin-toobusy typecheck
pnpm --filter @tarakamail/plugin-toobusy test
pnpm --filter @tarakamail/plugin-toobusy build
```

Source lives in [`plugins/toobusy`](../../plugins/toobusy). Runtime ID mappings are defined in [`plugins/plugin-map.json`](../plugin-map.json).

## License

MIT. See the repository-level [`LICENSE`](../../LICENSE).

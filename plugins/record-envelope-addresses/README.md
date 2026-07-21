# @tarakamail/plugin-record-envelope-addresses

TarakaMail built-in record-envelope-addresses plugin. Its compatibility runtime ID is `record_envelope_addresses`.

## Enable

Add the runtime ID to the installation's `config/plugins` file:

```text
record_envelope_addresses
```

The package is pure ESM. Programmatic consumers can import its mutable default plugin object or its named hook functions:

```ts
import plugin from '@tarakamail/plugin-record-envelope-addresses'
```

## Development

From the repository root:

```sh
pnpm --filter @tarakamail/plugin-record-envelope-addresses typecheck
pnpm --filter @tarakamail/plugin-record-envelope-addresses test
pnpm --filter @tarakamail/plugin-record-envelope-addresses build
```

Source lives in [`plugins/record-envelope-addresses`](../../plugins/record-envelope-addresses). Runtime ID mappings are defined in [`plugins/plugin-map.json`](../plugin-map.json).

## License

MIT. See the repository-level [`LICENSE`](../../LICENSE).

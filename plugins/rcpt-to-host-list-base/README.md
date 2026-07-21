# @tarakamail/plugin-rcpt-to-host-list-base

TarakaMail built-in rcpt-to-host-list-base plugin. Its compatibility runtime ID is `rcpt_to.host_list_base`.

## Enable

Add the runtime ID to the installation's `config/plugins` file:

```text
rcpt_to.host_list_base
```

The package is pure ESM. Programmatic consumers can import its mutable default plugin object or its named hook functions:

```ts
import plugin from '@tarakamail/plugin-rcpt-to-host-list-base'
```

## Development

From the repository root:

```sh
pnpm --filter @tarakamail/plugin-rcpt-to-host-list-base typecheck
pnpm --filter @tarakamail/plugin-rcpt-to-host-list-base test
pnpm --filter @tarakamail/plugin-rcpt-to-host-list-base build
```

Source lives in [`plugins/rcpt-to-host-list-base`](../../plugins/rcpt-to-host-list-base). Runtime ID mappings are defined in [`plugins/plugin-map.json`](../plugin-map.json).

## License

MIT. See the repository-level [`LICENSE`](../../LICENSE).

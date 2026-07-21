# @tarakamail/plugin-rcpt-to-in-host-list

TarakaMail built-in rcpt-to-in-host-list plugin. Its compatibility runtime ID is `rcpt_to.in_host_list`.

## Enable

Add the runtime ID to the installation's `config/plugins` file:

```text
rcpt_to.in_host_list
```

The package is pure ESM. Programmatic consumers can import its mutable default plugin object or its named hook functions:

```ts
import plugin from '@tarakamail/plugin-rcpt-to-in-host-list'
```

## Development

From the repository root:

```sh
pnpm --filter @tarakamail/plugin-rcpt-to-in-host-list typecheck
pnpm --filter @tarakamail/plugin-rcpt-to-in-host-list test
pnpm --filter @tarakamail/plugin-rcpt-to-in-host-list build
```

Source lives in [`plugins/rcpt-to-in-host-list`](../../plugins/rcpt-to-in-host-list). Runtime ID mappings are defined in [`plugins/plugin-map.json`](../plugin-map.json).

## License

MIT. See the repository-level [`LICENSE`](../../LICENSE).

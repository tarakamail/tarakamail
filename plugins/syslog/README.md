# @tarakamail/plugin-syslog

Haraka plugin that logs to syslog

Runtime plugin ID: `syslog`.

## Usage

```ts
import plugin from '@tarakamail/plugin-syslog'
```

TarakaMail loads this package through its built-in plugin registry. Runtime configuration defaults are in `config/` when supplied upstream.

## Development

```sh
pnpm --filter @tarakamail/plugin-syslog typecheck
pnpm --filter @tarakamail/plugin-syslog test
pnpm --filter @tarakamail/plugin-syslog build
```

## License

Licensed under the repository-level [MIT License](../../LICENSE).

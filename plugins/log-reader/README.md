# @tarakamail/plugin-log-reader

display log entries from haraka log files via HTTP

Runtime plugin ID: `log-reader`.

## Usage

```ts
import plugin from '@tarakamail/plugin-log-reader'
```

TarakaMail loads this package through its built-in plugin registry. Runtime configuration defaults are in `config/` when supplied upstream.

## Development

```sh
pnpm --filter @tarakamail/plugin-log-reader typecheck
pnpm --filter @tarakamail/plugin-log-reader test
pnpm --filter @tarakamail/plugin-log-reader build
```

## License

Licensed under the repository-level [MIT License](../../LICENSE).

# @tarakamail/plugin-early-talker

Haraka plugin that detects early talkers

Runtime plugin ID: `early_talker`.

## Usage

```ts
import plugin from '@tarakamail/plugin-early-talker'
```

TarakaMail loads this package through its built-in plugin registry. Runtime configuration defaults are in `config/` when supplied upstream.

## Development

```sh
pnpm --filter @tarakamail/plugin-early-talker typecheck
pnpm --filter @tarakamail/plugin-early-talker test
pnpm --filter @tarakamail/plugin-early-talker build
```

## License

Licensed under the repository-level [MIT License](../../LICENSE).

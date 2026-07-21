# @tarakamail/plugin-clamd

Haraka plugin that scans emails with clamd

Runtime plugin ID: `clamd`.

## Usage

```ts
import plugin from '@tarakamail/plugin-clamd'
```

TarakaMail loads this package through its built-in plugin registry. Runtime configuration defaults are in `config/` when supplied upstream.

## Development

```sh
pnpm --filter @tarakamail/plugin-clamd typecheck
pnpm --filter @tarakamail/plugin-clamd test
pnpm --filter @tarakamail/plugin-clamd build
```

## License

Licensed under the repository-level [MIT License](../../LICENSE).

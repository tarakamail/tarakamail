# @tarakamail/plugin-dcc

Haraka plugin that scans messages with DCC

Runtime plugin ID: `dcc`.

## Usage

```ts
import plugin from '@tarakamail/plugin-dcc'
```

TarakaMail loads this package through its built-in plugin registry. Runtime configuration defaults are in `config/` when supplied upstream.

## Development

```sh
pnpm --filter @tarakamail/plugin-dcc typecheck
pnpm --filter @tarakamail/plugin-dcc test
pnpm --filter @tarakamail/plugin-dcc build
```

## License

Licensed under the repository-level [MIT License](../../LICENSE).

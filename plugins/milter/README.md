# @tarakamail/plugin-milter

Haraka milter plugin

Runtime plugin ID: `milter`.

## Usage

```ts
import plugin from '@tarakamail/plugin-milter'
```

TarakaMail loads this package through its built-in plugin registry. Runtime configuration defaults are in `config/` when supplied upstream.

## Development

```sh
pnpm --filter @tarakamail/plugin-milter typecheck
pnpm --filter @tarakamail/plugin-milter test
pnpm --filter @tarakamail/plugin-milter build
```

## License

Licensed under the repository-level [MIT License](../../LICENSE).

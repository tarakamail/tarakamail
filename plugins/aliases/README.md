# @tarakamail/plugin-aliases

Haraka plugin that add aliases

Runtime plugin ID: `aliases`.

## Usage

```ts
import plugin from '@tarakamail/plugin-aliases'
```

TarakaMail loads this package through its built-in plugin registry. Runtime configuration defaults are in `config/` when supplied upstream.

## Development

```sh
pnpm --filter @tarakamail/plugin-aliases typecheck
pnpm --filter @tarakamail/plugin-aliases test
pnpm --filter @tarakamail/plugin-aliases build
```

## License

Licensed under the repository-level [MIT License](../../LICENSE).

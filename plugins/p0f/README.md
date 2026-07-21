# @tarakamail/plugin-p0f

Haraka plugin that adds TCP fingerprinting

Runtime plugin ID: `p0f`.

## Usage

```ts
import plugin from '@tarakamail/plugin-p0f'
```

TarakaMail loads this package through its built-in plugin registry. Runtime configuration defaults are in `config/` when supplied upstream.

## Development

```sh
pnpm --filter @tarakamail/plugin-p0f typecheck
pnpm --filter @tarakamail/plugin-p0f test
pnpm --filter @tarakamail/plugin-p0f build
```

## License

Licensed under the repository-level [MIT License](../../LICENSE).

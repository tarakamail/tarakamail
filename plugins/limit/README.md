# @tarakamail/plugin-limit

enforce various types of limits on remote MTAs

Runtime plugin ID: `limit`.

## Usage

```ts
import plugin from '@tarakamail/plugin-limit'
```

TarakaMail loads this package through its built-in plugin registry. Runtime configuration defaults are in `config/` when supplied upstream.

## Development

```sh
pnpm --filter @tarakamail/plugin-limit typecheck
pnpm --filter @tarakamail/plugin-limit test
pnpm --filter @tarakamail/plugin-limit build
```

## License

Licensed under the repository-level [MIT License](../../LICENSE).

# @tarakamail/plugin-avg

Haraka plugin for the AVG virus scanner

Runtime plugin ID: `avg`.

## Usage

```ts
import plugin from '@tarakamail/plugin-avg'
```

TarakaMail loads this package through its built-in plugin registry. Runtime configuration defaults are in `config/` when supplied upstream.

## Development

```sh
pnpm --filter @tarakamail/plugin-avg typecheck
pnpm --filter @tarakamail/plugin-avg test
pnpm --filter @tarakamail/plugin-avg build
```

## License

Licensed under the repository-level [MIT License](../../LICENSE).

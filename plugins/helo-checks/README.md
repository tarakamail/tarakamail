# @tarakamail/plugin-helo-checks

Haraka plugin checks the HELO string.

Runtime plugin ID: `helo.checks`.

## Usage

```ts
import plugin from '@tarakamail/plugin-helo-checks'
```

TarakaMail loads this package through its built-in plugin registry. Runtime configuration defaults are in `config/` when supplied upstream.

## Development

```sh
pnpm --filter @tarakamail/plugin-helo-checks typecheck
pnpm --filter @tarakamail/plugin-helo-checks test
pnpm --filter @tarakamail/plugin-helo-checks build
```

## License

Licensed under the repository-level [MIT License](../../LICENSE).

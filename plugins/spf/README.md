# @tarakamail/plugin-spf

Sender Policy Framework (SPF) plugin for Haraka

Runtime plugin ID: `spf`.

## Usage

```ts
import plugin from '@tarakamail/plugin-spf'
```

TarakaMail loads this package through its built-in plugin registry. Runtime configuration defaults are in `config/` when supplied upstream.

## Development

```sh
pnpm --filter @tarakamail/plugin-spf typecheck
pnpm --filter @tarakamail/plugin-spf test
pnpm --filter @tarakamail/plugin-spf build
```

## License

Licensed under the repository-level [MIT License](../../LICENSE).

# @tarakamail/plugin-uribl

Haraka plugin that checks domains in emails against URI blacklists

Runtime plugin ID: `uribl`.

## Usage

```ts
import plugin from '@tarakamail/plugin-uribl'
```

TarakaMail loads this package through its built-in plugin registry. Runtime configuration defaults are in `config/` when supplied upstream.

## Development

```sh
pnpm --filter @tarakamail/plugin-uribl typecheck
pnpm --filter @tarakamail/plugin-uribl test
pnpm --filter @tarakamail/plugin-uribl build
```

## License

Licensed under the repository-level [MIT License](../../LICENSE).

# @tarakamail/plugin-dkim

Haraka DKIM plugin

Runtime plugin ID: `dkim`.

## Usage

```ts
import plugin from '@tarakamail/plugin-dkim'
```

TarakaMail loads this package through its built-in plugin registry. Runtime configuration defaults are in `config/` when supplied upstream.

## Development

```sh
pnpm --filter @tarakamail/plugin-dkim typecheck
pnpm --filter @tarakamail/plugin-dkim test
pnpm --filter @tarakamail/plugin-dkim build
```

## License

Licensed under the repository-level [MIT License](../../LICENSE).

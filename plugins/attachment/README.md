# @tarakamail/plugin-attachment

A message attachment scanning plugin for Haraka

Runtime plugin ID: `attachment`.

## Usage

```ts
import plugin from '@tarakamail/plugin-attachment'
```

TarakaMail loads this package through its built-in plugin registry. Runtime configuration defaults are in `config/` when supplied upstream.

## Development

```sh
pnpm --filter @tarakamail/plugin-attachment typecheck
pnpm --filter @tarakamail/plugin-attachment test
pnpm --filter @tarakamail/plugin-attachment build
```

## License

Licensed under the repository-level [MIT License](../../LICENSE).

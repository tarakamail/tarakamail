# @tarakamail/plugin-relay

Haraka plugin for managing relay permissions

Runtime plugin ID: `relay`.

## Usage

```ts
import plugin from '@tarakamail/plugin-relay'
```

TarakaMail loads this package through its built-in plugin registry. Runtime configuration defaults are in `config/` when supplied upstream.

## Development

```sh
pnpm --filter @tarakamail/plugin-relay typecheck
pnpm --filter @tarakamail/plugin-relay test
pnpm --filter @tarakamail/plugin-relay build
```

## License

Licensed under the repository-level [MIT License](../../LICENSE).

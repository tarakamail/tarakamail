# @tarakamail/plugin-recipient-routes

Haraka plugin that validates and routes mail based on recipient domain or address

Runtime plugin ID: `recipient-routes`.

## Usage

```ts
import plugin from '@tarakamail/plugin-recipient-routes'
```

TarakaMail loads this package through its built-in plugin registry. Runtime configuration defaults are in `config/` when supplied upstream.

## Development

```sh
pnpm --filter @tarakamail/plugin-recipient-routes typecheck
pnpm --filter @tarakamail/plugin-recipient-routes test
pnpm --filter @tarakamail/plugin-recipient-routes build
```

## License

Licensed under the repository-level [MIT License](../../LICENSE).

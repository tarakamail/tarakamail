# @tarakamail/plugin-access

Haraka plugin for ACLs for email connections

Runtime plugin ID: `access`.

## Usage

```ts
import plugin from '@tarakamail/plugin-access'
```

TarakaMail loads this package through its built-in plugin registry. Runtime configuration defaults are in `config/` when supplied upstream.

## Development

```sh
pnpm --filter @tarakamail/plugin-access typecheck
pnpm --filter @tarakamail/plugin-access test
pnpm --filter @tarakamail/plugin-access build
```

## License

Licensed under the repository-level [MIT License](../../LICENSE).

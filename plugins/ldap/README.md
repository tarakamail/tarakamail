# @tarakamail/plugin-ldap

Haraka plugin for LDAP

Runtime plugin ID: `ldap`.

## Usage

```ts
import plugin from '@tarakamail/plugin-ldap'
```

TarakaMail loads this package through its built-in plugin registry. Runtime configuration defaults are in `config/` when supplied upstream.

## Development

```sh
pnpm --filter @tarakamail/plugin-ldap typecheck
pnpm --filter @tarakamail/plugin-ldap test
pnpm --filter @tarakamail/plugin-ldap build
```

## License

Licensed under the repository-level [MIT License](../../LICENSE).

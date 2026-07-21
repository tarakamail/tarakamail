# @tarakamail/plugin-auth-ldap

Haraka plugin that uses an LDAP bind to authenticate users

Runtime plugin ID: `auth-ldap`.

## Usage

```ts
import plugin from '@tarakamail/plugin-auth-ldap'
```

TarakaMail loads this package through its built-in plugin registry. Runtime configuration defaults are in `config/` when supplied upstream.

## Development

```sh
pnpm --filter @tarakamail/plugin-auth-ldap typecheck
pnpm --filter @tarakamail/plugin-auth-ldap test
pnpm --filter @tarakamail/plugin-auth-ldap build
```

## License

Licensed under the repository-level [MIT License](../../LICENSE).

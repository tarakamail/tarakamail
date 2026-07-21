# @tarakamail/plugin-rcpt-ldap

Haraka plugin that validates recipients against an LDAP server

Runtime plugin ID: `rcpt-ldap`.

## Usage

```ts
import plugin from '@tarakamail/plugin-rcpt-ldap'
```

TarakaMail loads this package through its built-in plugin registry. Runtime configuration defaults are in `config/` when supplied upstream.

## Development

```sh
pnpm --filter @tarakamail/plugin-rcpt-ldap typecheck
pnpm --filter @tarakamail/plugin-rcpt-ldap test
pnpm --filter @tarakamail/plugin-rcpt-ldap build
```

## License

Licensed under the repository-level [MIT License](../../LICENSE).

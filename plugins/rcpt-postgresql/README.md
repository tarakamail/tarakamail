# @tarakamail/plugin-rcpt-postgresql

Haraka plugin that validates recipients against a PostgreSQL database

Runtime plugin ID: `rcpt-postgresql`.

## Usage

```ts
import plugin from '@tarakamail/plugin-rcpt-postgresql'
```

TarakaMail loads this package through its built-in plugin registry. Runtime configuration defaults are in `config/` when supplied upstream.

## Development

```sh
pnpm --filter @tarakamail/plugin-rcpt-postgresql typecheck
pnpm --filter @tarakamail/plugin-rcpt-postgresql test
pnpm --filter @tarakamail/plugin-rcpt-postgresql build
```

## License

Licensed under the repository-level [MIT License](../../LICENSE).

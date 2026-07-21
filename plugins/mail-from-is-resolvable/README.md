# @tarakamail/plugin-mail-from-is-resolvable

Haraka plugin that checks that the domain used in MAIL FROM is resolvable to an MX record

Runtime plugin ID: `mail_from.is_resolvable`.

## Usage

```ts
import plugin from '@tarakamail/plugin-mail-from-is-resolvable'
```

TarakaMail loads this package through its built-in plugin registry. Runtime configuration defaults are in `config/` when supplied upstream.

## Development

```sh
pnpm --filter @tarakamail/plugin-mail-from-is-resolvable typecheck
pnpm --filter @tarakamail/plugin-mail-from-is-resolvable test
pnpm --filter @tarakamail/plugin-mail-from-is-resolvable build
```

## License

Licensed under the repository-level [MIT License](../../LICENSE).

# @tarakamail/plugin-dovecot

Haraka mail plugin to communicate with Dovecot. Exist Mailbox and SMTP AUTH

Runtime plugin ID: `dovecot`.

## Usage

```ts
import plugin from '@tarakamail/plugin-dovecot'
```

TarakaMail loads this package through its built-in plugin registry. Runtime configuration defaults are in `config/` when supplied upstream.

## Development

```sh
pnpm --filter @tarakamail/plugin-dovecot typecheck
pnpm --filter @tarakamail/plugin-dovecot test
pnpm --filter @tarakamail/plugin-dovecot build
```

## License

Licensed under the repository-level [MIT License](../../LICENSE).

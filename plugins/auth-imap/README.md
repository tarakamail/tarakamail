# @tarakamail/plugin-auth-imap

Haraka plugin that authenticates against an IMAP server

Runtime plugin ID: `auth-imap`.

## Usage

```ts
import plugin from '@tarakamail/plugin-auth-imap'
```

TarakaMail loads this package through its built-in plugin registry. Runtime configuration defaults are in `config/` when supplied upstream.

## Development

```sh
pnpm --filter @tarakamail/plugin-auth-imap typecheck
pnpm --filter @tarakamail/plugin-auth-imap test
pnpm --filter @tarakamail/plugin-auth-imap build
```

## License

Licensed under the repository-level [MIT License](../../LICENSE).

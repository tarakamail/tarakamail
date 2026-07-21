# @tarakamail/plugin-spamassassin

Haraka plugin that scans messages with SpamAssassin

Runtime plugin ID: `spamassassin`.

## Usage

```ts
import plugin from '@tarakamail/plugin-spamassassin'
```

TarakaMail loads this package through its built-in plugin registry. Runtime configuration defaults are in `config/` when supplied upstream.

## Development

```sh
pnpm --filter @tarakamail/plugin-spamassassin typecheck
pnpm --filter @tarakamail/plugin-spamassassin test
pnpm --filter @tarakamail/plugin-spamassassin build
```

## License

Licensed under the repository-level [MIT License](../../LICENSE).

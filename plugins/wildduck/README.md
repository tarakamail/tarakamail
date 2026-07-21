# @tarakamail/plugin-wildduck

Haraka plugin for processing incoming messages for the WildDuck IMAP server

Runtime plugin ID: `wildduck`.

## Usage

```ts
import plugin from '@tarakamail/plugin-wildduck'
```

TarakaMail loads this package through its built-in plugin registry. Runtime configuration defaults are in `config/` when supplied upstream.

## Development

```sh
pnpm --filter @tarakamail/plugin-wildduck typecheck
pnpm --filter @tarakamail/plugin-wildduck test
pnpm --filter @tarakamail/plugin-wildduck build
```

## License

This package is licensed under EUPL-1.1+. See [LICENSE](./LICENSE).

# @tarakamail/plugin-known-senders

Increase the reputation of recognized sender domains.

Runtime plugin ID: `known-senders`.

## Usage

```ts
import plugin from '@tarakamail/plugin-known-senders'
```

TarakaMail loads this package through its built-in plugin registry. Runtime configuration defaults are in `config/` when supplied upstream.

## Development

```sh
pnpm --filter @tarakamail/plugin-known-senders typecheck
pnpm --filter @tarakamail/plugin-known-senders test
pnpm --filter @tarakamail/plugin-known-senders build
```

## License

Licensed under the repository-level [MIT License](../../LICENSE).

# @tarakamail/plugin-messagesniffer

Haraka plugin that filters messages with messagesniffer

Runtime plugin ID: `messagesniffer`.

## Usage

```ts
import plugin from '@tarakamail/plugin-messagesniffer'
```

TarakaMail loads this package through its built-in plugin registry. Runtime configuration defaults are in `config/` when supplied upstream.

## Development

```sh
pnpm --filter @tarakamail/plugin-messagesniffer typecheck
pnpm --filter @tarakamail/plugin-messagesniffer test
pnpm --filter @tarakamail/plugin-messagesniffer build
```

## License

Licensed under the repository-level [MIT License](../../LICENSE).

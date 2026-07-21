# @tarakamail/plugin-queue-rabbitmq

Haraka plugin that delivers emails to rabbitmq

Runtime plugin ID: `queue-rabbitmq`.

## Usage

```ts
import plugin from '@tarakamail/plugin-queue-rabbitmq'
```

TarakaMail loads this package through its built-in plugin registry. Runtime configuration defaults are in `config/` when supplied upstream.

## Development

```sh
pnpm --filter @tarakamail/plugin-queue-rabbitmq typecheck
pnpm --filter @tarakamail/plugin-queue-rabbitmq test
pnpm --filter @tarakamail/plugin-queue-rabbitmq build
```

## License

Licensed under the repository-level [MIT License](../../LICENSE).

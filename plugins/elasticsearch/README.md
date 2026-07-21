# @tarakamail/plugin-elasticsearch

Haraka plugin that saves logs to Elasticsearch

Runtime plugin ID: `elasticsearch`.

## Usage

```ts
import plugin from '@tarakamail/plugin-elasticsearch'
```

TarakaMail loads this package through its built-in plugin registry. Runtime configuration defaults are in `config/` when supplied upstream.

## Development

```sh
pnpm --filter @tarakamail/plugin-elasticsearch typecheck
pnpm --filter @tarakamail/plugin-elasticsearch test
pnpm --filter @tarakamail/plugin-elasticsearch build
```

## License

Licensed under the repository-level [MIT License](../../LICENSE).

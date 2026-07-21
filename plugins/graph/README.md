# @tarakamail/plugin-graph

A SQLite backed graph plugin.

Runtime plugin ID: `graph`.

## Usage

```ts
import plugin from '@tarakamail/plugin-graph'
```

TarakaMail loads this package through its built-in plugin registry. Runtime configuration defaults are in `config/` when supplied upstream.

## Development

```sh
pnpm --filter @tarakamail/plugin-graph typecheck
pnpm --filter @tarakamail/plugin-graph test
pnpm --filter @tarakamail/plugin-graph build
```

## License

The captured upstream snapshot did not declare a license; do not publish this package until its license is clarified.

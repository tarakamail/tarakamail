# @tarakamail/plugin-fcrdns

Haraka plugin that checks a remote for Forward Confirmed reverse DNS

Runtime plugin ID: `fcrdns`.

## Usage

```ts
import plugin from '@tarakamail/plugin-fcrdns'
```

TarakaMail loads this package through its built-in plugin registry. Runtime configuration defaults are in `config/` when supplied upstream.

## Development

```sh
pnpm --filter @tarakamail/plugin-fcrdns typecheck
pnpm --filter @tarakamail/plugin-fcrdns test
pnpm --filter @tarakamail/plugin-fcrdns build
```

## License

Licensed under the repository-level [MIT License](../../LICENSE).

# @tarakamail/plugin-geoip

provide geographic information about mail senders.

Runtime plugin ID: `geoip`.

## Usage

```ts
import plugin from '@tarakamail/plugin-geoip'
```

TarakaMail loads this package through its built-in plugin registry. Runtime configuration defaults are in `config/` when supplied upstream.

## Development

```sh
pnpm --filter @tarakamail/plugin-geoip typecheck
pnpm --filter @tarakamail/plugin-geoip test
pnpm --filter @tarakamail/plugin-geoip build
```

## License

Licensed under the repository-level [MIT License](../../LICENSE).

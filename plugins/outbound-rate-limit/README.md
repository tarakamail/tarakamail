# @tarakamail/plugin-outbound-rate-limit

Haraka Plugin for outbound rate limits

Runtime plugin ID: `outbound-rate-limit`.

## Usage

```ts
import plugin from '@tarakamail/plugin-outbound-rate-limit'
```

TarakaMail loads this package through its built-in plugin registry. Runtime configuration defaults are in `config/` when supplied upstream.

## Development

```sh
pnpm --filter @tarakamail/plugin-outbound-rate-limit typecheck
pnpm --filter @tarakamail/plugin-outbound-rate-limit test
pnpm --filter @tarakamail/plugin-outbound-rate-limit build
```

## License

Licensed under the repository-level [MIT License](../../LICENSE).

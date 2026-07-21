# @tarakamail/plugin-dmarc-perl

Haraka plugin that DMARC validates incoming messages

Runtime plugin ID: `dmarc-perl`.

## Usage

```ts
import plugin from '@tarakamail/plugin-dmarc-perl'
```

TarakaMail loads this package through its built-in plugin registry. Runtime configuration defaults are in `config/` when supplied upstream.

## Development

```sh
pnpm --filter @tarakamail/plugin-dmarc-perl typecheck
pnpm --filter @tarakamail/plugin-dmarc-perl test
pnpm --filter @tarakamail/plugin-dmarc-perl build
```

## License

Licensed under the repository-level [MIT License](../../LICENSE).

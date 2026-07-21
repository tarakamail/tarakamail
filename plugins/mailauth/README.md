# @tarakamail/plugin-mailauth

SPF, DKIM, DMARC, ARC, BIMI validator for Haraka

Runtime plugin ID: `mailauth`.

## Usage

```ts
import plugin from '@tarakamail/plugin-mailauth'
```

TarakaMail loads this package through its built-in plugin registry. Runtime configuration defaults are in `config/` when supplied upstream.

## Development

```sh
pnpm --filter @tarakamail/plugin-mailauth typecheck
pnpm --filter @tarakamail/plugin-mailauth test
pnpm --filter @tarakamail/plugin-mailauth build
```

## License

Licensed under the repository-level [MIT License](../../LICENSE).

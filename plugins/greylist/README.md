# @tarakamail/plugin-greylist

Haraka plugin that implements greylisting

Runtime plugin ID: `greylist`.

## Usage

```ts
import plugin from '@tarakamail/plugin-greylist'
```

TarakaMail loads this package through its built-in plugin registry. Runtime configuration defaults are in `config/` when supplied upstream.

## Development

```sh
pnpm --filter @tarakamail/plugin-greylist typecheck
pnpm --filter @tarakamail/plugin-greylist test
pnpm --filter @tarakamail/plugin-greylist build
```

## License

Licensed under the repository-level [MIT License](../../LICENSE).

# @tarakamail/plugin-bounce

Provide multiple configurable strategies to detect, validate, and process email bounces

Runtime plugin ID: `bounce`.

## Usage

```ts
import plugin from '@tarakamail/plugin-bounce'
```

TarakaMail loads this package through its built-in plugin registry. Runtime configuration defaults are in `config/` when supplied upstream.

## Development

```sh
pnpm --filter @tarakamail/plugin-bounce typecheck
pnpm --filter @tarakamail/plugin-bounce test
pnpm --filter @tarakamail/plugin-bounce build
```

## License

Licensed under the repository-level [MIT License](../../LICENSE).

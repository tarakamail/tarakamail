# @tarakamail/plugin-watch

Watch live SMTP traffic in a web interface

Runtime plugin ID: `watch`.

## Usage

```ts
import plugin from '@tarakamail/plugin-watch'
```

TarakaMail loads this package through its built-in plugin registry. Runtime configuration defaults are in `config/` when supplied upstream.

## Development

```sh
pnpm --filter @tarakamail/plugin-watch typecheck
pnpm --filter @tarakamail/plugin-watch test
pnpm --filter @tarakamail/plugin-watch build
```

## License

Licensed under the repository-level [MIT License](../../LICENSE).

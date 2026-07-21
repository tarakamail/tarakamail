# @tarakamail/plugin-karma

A heuristics scoring and reputation engine for SMTP connections

Runtime plugin ID: `karma`.

## Usage

```ts
import plugin from '@tarakamail/plugin-karma'
```

TarakaMail loads this package through its built-in plugin registry. Runtime configuration defaults are in `config/` when supplied upstream.

## Development

```sh
pnpm --filter @tarakamail/plugin-karma typecheck
pnpm --filter @tarakamail/plugin-karma test
pnpm --filter @tarakamail/plugin-karma build
```

## License

Licensed under the repository-level [MIT License](../../LICENSE).

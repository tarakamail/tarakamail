# @tarakamail/plugin-rspamd

Haraka plugin for rspamd

Runtime plugin ID: `rspamd`.

## Usage

```ts
import plugin from '@tarakamail/plugin-rspamd'
```

TarakaMail loads this package through its built-in plugin registry. Runtime configuration defaults are in `config/` when supplied upstream.

## Development

```sh
pnpm --filter @tarakamail/plugin-rspamd typecheck
pnpm --filter @tarakamail/plugin-rspamd test
pnpm --filter @tarakamail/plugin-rspamd build
```

## License

Licensed under the repository-level [MIT License](../../LICENSE).

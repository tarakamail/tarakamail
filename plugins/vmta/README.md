# @tarakamail/plugin-vmta

Administer virtual MTAs for the outbound traffic

Runtime plugin ID: `vmta`.

## Usage

```ts
import plugin from '@tarakamail/plugin-vmta'
```

TarakaMail loads this package through its built-in plugin registry. Runtime configuration defaults are in `config/` when supplied upstream.

## Development

```sh
pnpm --filter @tarakamail/plugin-vmta typecheck
pnpm --filter @tarakamail/plugin-vmta test
pnpm --filter @tarakamail/plugin-vmta build
```

## License

Licensed under the repository-level [MIT License](../../LICENSE).

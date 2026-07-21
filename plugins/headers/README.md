# @tarakamail/plugin-headers

Haraka plugin that performs tests on email headers

Runtime plugin ID: `headers`.

## Usage

```ts
import plugin from '@tarakamail/plugin-headers'
```

TarakaMail loads this package through its built-in plugin registry. Runtime configuration defaults are in `config/` when supplied upstream.

## Development

```sh
pnpm --filter @tarakamail/plugin-headers typecheck
pnpm --filter @tarakamail/plugin-headers test
pnpm --filter @tarakamail/plugin-headers build
```

## License

Licensed under the repository-level [MIT License](../../LICENSE).

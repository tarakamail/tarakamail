# @tarakamail/plugin-qmail-deliverable

Haraka plugin that validates recipients against Qmail::Deliverable

Runtime plugin ID: `qmail-deliverable`.

## Usage

```ts
import plugin from '@tarakamail/plugin-qmail-deliverable'
```

TarakaMail loads this package through its built-in plugin registry. Runtime configuration defaults are in `config/` when supplied upstream.

## Development

```sh
pnpm --filter @tarakamail/plugin-qmail-deliverable typecheck
pnpm --filter @tarakamail/plugin-qmail-deliverable test
pnpm --filter @tarakamail/plugin-qmail-deliverable build
```

## License

Licensed under the repository-level [MIT License](../../LICENSE).

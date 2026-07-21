# @tarakamail/plugin-dns-list

Haraka plugin for DNS lists (DNSBL, DNSWL)

Runtime plugin ID: `dns-list`.

## Usage

```ts
import plugin from '@tarakamail/plugin-dns-list'
```

TarakaMail loads this package through its built-in plugin registry. Runtime configuration defaults are in `config/` when supplied upstream.

## Development

```sh
pnpm --filter @tarakamail/plugin-dns-list typecheck
pnpm --filter @tarakamail/plugin-dns-list test
pnpm --filter @tarakamail/plugin-dns-list build
```

## License

Licensed under the repository-level [MIT License](../../LICENSE).

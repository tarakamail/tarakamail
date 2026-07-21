# @tarakamail/plugin-asn

look up ASN of remote MTA

Runtime plugin ID: `asn`.

## Usage

```ts
import plugin from '@tarakamail/plugin-asn'
```

TarakaMail loads this package through its built-in plugin registry. Runtime configuration defaults are in `config/` when supplied upstream.

## Development

```sh
pnpm --filter @tarakamail/plugin-asn typecheck
pnpm --filter @tarakamail/plugin-asn test
pnpm --filter @tarakamail/plugin-asn build
```

## License

Licensed under the repository-level [MIT License](../../LICENSE).

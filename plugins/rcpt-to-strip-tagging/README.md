# @tarakamail/plugin-rcpt-to-strip-tagging

Strip email addresses of tagging (e.g. foo-tag@example.com -> foo@example.com)

Runtime plugin ID: `rcpt_to-strip-tagging`.

## Usage

```ts
import plugin from '@tarakamail/plugin-rcpt-to-strip-tagging'
```

TarakaMail loads this package through its built-in plugin registry. Runtime configuration defaults are in `config/` when supplied upstream.

## Development

```sh
pnpm --filter @tarakamail/plugin-rcpt-to-strip-tagging typecheck
pnpm --filter @tarakamail/plugin-rcpt-to-strip-tagging test
pnpm --filter @tarakamail/plugin-rcpt-to-strip-tagging build
```

## License

Licensed under the repository-level [MIT License](../../LICENSE).

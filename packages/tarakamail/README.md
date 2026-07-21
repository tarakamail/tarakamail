# tarakamail

TypeScript SMTP server application and command-line interface based on Haraka.

## Commands

`tarakamail` is the primary executable. The package also provides a compatibility `haraka` executable.

```sh
tarakamail --version
tarakamail --list
tarakamail --install ./mail-server
tarakamail -c ./mail-server
```

## Development

From the repository root:

```sh
pnpm --filter tarakamail typecheck
pnpm --filter tarakamail test
pnpm --filter tarakamail build
```

See the repository [README](../../README.md) and [migration notes](../../MIGRATING.md) for workspace-wide details.

## License

MIT. See the repository-level [`LICENSE`](../../LICENSE).

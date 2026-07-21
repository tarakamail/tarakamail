# @tarakamail/net-utils

DNS, IP address, endpoint, MX, and host-pool utilities for TarakaMail.

Install it with `pnpm add @tarakamail/net-utils`.

## Usage

```ts
import netUtils from '@tarakamail/net-utils'

const privateAddress = netUtils.is_private_ip('192.168.1.1')
```

## Development

From the repository root:

```sh
pnpm --filter @tarakamail/net-utils typecheck
pnpm --filter @tarakamail/net-utils test
pnpm --filter @tarakamail/net-utils build
```

Source lives in [`packages/net-utils`](../../packages/net-utils). Migration and compatibility notes are maintained in [`MIGRATING.md`](../../MIGRATING.md).

## License

MIT. See the repository-level [`LICENSE`](../../LICENSE).

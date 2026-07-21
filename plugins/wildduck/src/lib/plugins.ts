import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const wildDuckPluginsModule = require.resolve('@zone-eu/wildduck/lib/plugins.js')
const wildDuckRequire = createRequire(wildDuckPluginsModule)
const PluginHandler = wildDuckRequire('@zone-eu/wild-plugins')

export function createWildDuckPluginHandler({ config, db, logger }) {
  const pluginsPath = config.plugins.pluginsPath
  return new PluginHandler({
    context: 'receiver',
    corePluginsPath: pluginsPath,
    pluginsPath,
    plugins: config.plugins.conf,
    log: config.gelf,
    db,
    logger,
  })
}

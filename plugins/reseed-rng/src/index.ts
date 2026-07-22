import crypto from 'node:crypto'


export function hookInitChild (next) {
    Math.seedrandom(crypto.randomBytes(256).toString('hex'))
    this.logdebug('reseeded rng')
    next()
}

const plugin = { hookInitChild }
export default plugin

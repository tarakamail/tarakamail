import { promisify } from 'node:util'

// Thin promise wrappers over the callback-only ldapjs v3 client API.
// Each helper settles exactly once, so callers don't need their own
// once-guards.

let bindAsync = (client, dn, pw) => promisify(client.bind.bind(client))(dn, pw)

let unbindAsync = (client) => promisify(client.unbind.bind(client))()

// Run a search and resolve with the collected entries.
// ldapjs's `search()` invokes its callback with an EventEmitter rather than
// the results, so promisify can't handle it directly. We attach the three
// terminal listeners (searchEntry / error / end) and settle on the first
// one that fires a terminal event.
let searchAll = (client, base, opts) =>
  new Promise((resolve, reject) => {
    client.search(base, opts, (search_error, res) => {
      if (search_error) return reject(search_error)
      const entries = []
      let settled = false
      const settle = (fn, value) => {
        if (settled) return
        settled = true
        fn(value)
      }
      res.on('searchEntry', (entry) => entries.push(entry))
      res.on('error', (err) => settle(reject, err))
      res.on('end', () => settle(resolve, entries))
    })
  })

let poolGet = (pool) =>
  new Promise((resolve, reject) => {
    pool.get((err, client) => (err ? reject(err) : resolve(client)))
  })

export { bindAsync, poolGet, searchAll, unbindAsync }

const defaultExport = { bindAsync, poolGet, searchAll, unbindAsync }
export default defaultExport

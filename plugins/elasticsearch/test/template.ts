const moduleDir = fileURLToPath(new URL('.', import.meta.url))
import { fileURLToPath } from 'node:url'

import { describe, it, beforeEach } from 'vitest'

import { makeConnection, makePlugin } from '@tarakamail/test-fixtures'

import assert from 'node:assert'
import fs from 'node:fs'
import path from 'node:path'

import utils from '@tarakamail/core/utils'



function setup() {
  let plugin
  try {
    plugin = makePlugin('../src/index', { register: false })
  } catch (e) {
    console.error(`unable to load elasticsearch plugin: ${e}`)
    throw new Error('failed to load elasticsearch', { cause: e })
  }

  plugin.config.rootPath = path.resolve(moduleDir, '..', '..', 'config')
  return { plugin }
}

describe('templates', () => {
  let plugin
  beforeEach(() => {
    ;({ plugin } = setup())
  })

  it('saves component templates to ES', { timeout: 8000 }, async () => {
    plugin.loadEsIni()

    const filePath = path.resolve(moduleDir, '..', 'templates', 'component')
    const files = fs.readdirSync(filePath)

    await new Promise((resolve, reject) => {
      plugin.esConnect((err) => {
        if (err) return reject(err)

        for (const f of files) {
          if (path.extname(f) !== '.json') continue

          const data = fs.readFileSync(path.join(filePath, f))

          plugin.es.cluster
            .putComponentTemplate({
              name: `haraka-${f}`,
              ...JSON.parse(data),
            })
            .then((result) => {
              console.log(`${f}: ${result}`)
            })
            .catch((err2) => {
              console.error(err2)
            })
        }

        resolve()
      })
    })
  })

  // this only works AFTER all the component templates are stored
  it.skip(
    'saves a composable index template to ES',
    { timeout: 4000 },
    () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
      const filePath = path.resolve(moduleDir, '..', 'templates', 'index', 'composable.json')
      const template = JSON.parse(fs.readFileSync(filePath))

      plugin.loadEsIni()

      plugin.esConnect((err) => {
        assert.ifError(err)

        plugin.es.indices
          .putIndexTemplate({
            name: `haraka-results`,
            ...template,
          })
          .then((result) => {
            console.log(`${filePath}: ${result}`)
          })
          .catch((err2) => {
            console.error(err2)
          })
          .finally(done)
      })

}),
  )

  it(
    'saves a legacy index template to Elasticsearch',
    { timeout: 4000 },
    () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
      const filePath = path.resolve(moduleDir, '..', 'templates', 'index', 'v8.json')

      plugin.loadEsIni()

      plugin.esConnect((err) => {
        assert.ifError(err)

        if (err) return done()

        fs.readFile(filePath, 'utf8', (err2, data) => {
          if (err2) {
            console.error(err2)
            return done()
          }

          plugin.es.indices
            .putTemplate({
              name: '@tarakamail/core/results',
              indexPatterns: 'smtp-*',
              mappings: JSON.parse(data),
            })
            .then((result) => {
              console.log(result)
            })
            .catch((err3) => {
              if (err3.status !== 404) {
                console.error(err3)
              }
              // other tests are running, so currently
              // stored mapping may conflict
            })
            .finally(done)
        })
      })

}),
  )
})

describe('log_connection', () => {
  let plugin
  beforeEach(() => {
    ;({ plugin } = setup())
  })

  it('saves results to Elasticsearch', { timeout: 4000 }, () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    plugin.loadEsIni()
    plugin.esConnect((err) => {
      assert.ifError(err)

      const connection = makeConnection()
      connection.local.ip = '127.0.0.1'
      connection.remote.ip = '172.1.1.1'
      connection.uuid = utils.uuid()
      connection.count = { msg: { accepted: 1 } }
      connection.results.add({ name: 'rspamd' }, { msg: 'test' })

      // console.log(util.inspect(connection, { depth: null }));
      plugin.logConnection(() => {
        // assert.ok(1);
        done()
      }, connection)
    })

}))
})

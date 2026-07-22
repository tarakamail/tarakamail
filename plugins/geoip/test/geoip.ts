import { afterAll, beforeAll, beforeEach, describe, it, vi } from 'vitest'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'

import { makeConnection, makePlugin } from '@tarakamail/test-fixtures'

import assert from 'node:assert'
import path from 'node:path'

const databaseNames = ['GeoLite2-City.mmdb', 'GeoLite2-Country.mmdb', 'GeoLite2-ASN.mmdb']

const cityRecords = {
  '192.48.85.146': {
    continent: { code: 'NA' },
    country: { isoCode: 'US' },
    city: { names: { en: 'Seattle' } },
    location: { latitude: 47.6738, longitude: -122.3419 },
  },
  '199.176.179.3': {
    continent: { code: 'NA' },
    country: { isoCode: 'US' },
    location: { latitude: 38, longitude: -97 },
  },
  '41.78.192.1': {
    continent: { code: 'AF' },
    country: { isoCode: 'CD' },
    location: { latitude: 0, longitude: 25 },
  },
  '60.168.181.159': {
    continent: { code: 'AS' },
    country: { isoCode: 'CN' },
    location: { latitude: 32, longitude: 117 },
  },
  '2607:f060:b008:feed::6': {
    continent: { code: 'NA' },
    country: { isoCode: 'US' },
  },
}

const countryRecords = {
  '8.8.8.8': {
    continent: { code: 'NA' },
    country: { isoCode: 'US' },
  },
}

const asnRecords = {
  '192.48.85.146': {
    autonomousSystemNumber: 64512,
    autonomousSystemOrganization: 'TarakaMail Test Network',
  },
}

let fixturesDir

beforeAll(async () => {
  fixturesDir = await mkdtemp(path.join(tmpdir(), 'tarakamail-geoip-'))
  await Promise.all(databaseNames.map((name) => writeFile(path.join(fixturesDir, name), '')))
})

afterAll(async () => {
  await rm(fixturesDir, { recursive: true, force: true })
})

function openTestDatabase(dbPath) {
  switch (path.basename(dbPath)) {
    case 'GeoLite2-City.mmdb':
      return { get: (ip) => cityRecords[ip] }
    case 'GeoLite2-Country.mmdb':
      return { get: (ip) => countryRecords[ip] }
    case 'GeoLite2-ASN.mmdb':
      return { get: (ip) => asnRecords[ip] }
    default:
      throw new Error(`unexpected MaxMind database: ${dbPath}`)
  }
}

const pluginName = 'geoip'

let plugin
let connection

beforeEach(async () => {
  plugin = makePlugin('geoip', { register: false })
  await plugin.register()
  plugin.maxmind = { open: vi.fn(openTestDatabase) }
  connection = makeConnection({ withTxn: true })
})

describe('register', () => {
  it('config loaded', () => {
    assert.ok(plugin.cfg)
    assert.ok(plugin.cfg.main)
  })

  if (pluginName === 'geoip') {
    it('maxmind module loaded', () => {
      assert.ok(plugin.maxmind)
    })
  }

  if (pluginName === 'geoip-lite') {
    it('geoip-lite module loads', () => {
      assert.ok(plugin.geoip)
    })
  }
})

describe('database lookups', () => {
  beforeEach(async () => {
    if (pluginName === 'geoip') {
      plugin.cfg.main.dbdir = fixturesDir
      await plugin.loadDbs()
    }
  })

  describe('get_geoip', () => {
    it('no IP fails', () => {
      assert.ok(!plugin.getGeoip())
    })

    it('ipv4 private fails', () => {
      assert.ok(!plugin.getGeoip('192.168.2.3'))
    })

    it('ipv4 public passes', () => {
      const r = plugin.getGeoip('192.48.85.146')
      if (pluginName === 'geoip') {
        assert.equal(r.continent.code, 'NA')
        assert.equal(r.country.isoCode, 'US')
      }
      if (pluginName === 'geoip-lite') {
        assert.equal(r.country, 'US')
      }
    })

    if (pluginName === 'geoip') {
      it('ipv6 public passes', () => {
        const r = plugin.getGeoip('2607:f060:b008:feed::6')
        assert.equal(r.continent.code, 'NA')
        assert.equal(r.country.isoCode, 'US')
      })

      it('falls back to the country database', () => {
        const r = plugin.getGeoip('8.8.8.8')
        assert.equal(r.continent.code, 'NA')
        assert.equal(r.country.isoCode, 'US')
      })
    }
  })

  describe('lookup', { timeout: 4000 }, () => {
    it('seattle: lat + long', async () => {
      connection.remote.ip = '192.48.85.146'
      await new Promise((resolve) => {
        plugin.lookup(() => {
          const r = connection.results.get('geoip')
          assert.equal('US', r.country)
          if (r.continent) assert.equal('NA', r.continent)
          resolve()
        }, connection)
      })
    })

    it('michigan: lat + long', async () => {
      connection.remote.ip = '199.176.179.3'
      await new Promise((resolve) => {
        plugin.lookup(() => {
          const r = connection.results.get('geoip')
          assert.equal('US', r.country)
          if (r.continent) assert.equal('NA', r.continent)
          resolve()
        }, connection)
      })
    })
  })

  describe('calculate_distance', () => {
    // ServedBy ll: [ 47.6738, -122.3419 ],
    // WMISD  [ 38, -97 ]

    it('seattle to michigan', async () => {
      plugin.cfg.main.calcDistance = true
      plugin.localIp = '192.48.85.146'
      connection.remote.ip = '199.176.179.3'
      delete plugin.localGeoip
      const d = await plugin.calculateDistance(connection, [38, -97])
      assert.ok(d > 50 && d < 4000)
    })

    it('congo to china', async () => {
      plugin.cfg.main.calcDistance = true
      plugin.localIp = '41.78.192.1'
      connection.remote.ip = '60.168.181.159'
      delete plugin.localGeoip
      const d = await plugin.calculateDistance(connection, [38, -97])
      assert.ok(d > 10000)
    })
  })
})

describe('haversine', () => {
  it('WA to MI is 2000-2500km', () => {
    const r = plugin.haversine(47.673, -122.3419, 38, -97)
    assert.equal(r > 2000, true, r)
    assert.equal(r < 2500, true, r)
  })

  it('DRC to China is 7,000-15,000km', () => {
    const r = plugin.haversine(0, 25, 32, 117)
    assert.equal(r > 10000, true, r)
    assert.equal(r < 15000, true, r)
  })
})

describe('received_headers', () => {
  beforeEach(async () => {
    if (pluginName === 'geoip') {
      plugin.cfg.main.dbdir = fixturesDir
      await plugin.loadDbs()
    }
  })

  it('generates results for each received header', () => {
    connection.transaction.header.addEnd('Received', 'from [199.176.179.3]')
    connection.transaction.header.addEnd('Received', 'from [192.48.85.146]')
    const results = plugin.receivedHeaders(connection)
    assert.equal(results.length, 2)
  })
})

describe('add_headers', () => {
  it('calls next() when there is no transaction (C1)', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    connection.transaction = null
    plugin.addHeaders((rc) => {
      assert.equal(rc, undefined)
      done()
    }, connection)

}))
})

describe('ASN data flow (C2)', () => {
  beforeEach(async () => {
    plugin.cfg.main.dbdir = fixturesDir
    await plugin.loadDbs()
  })

  it('get_geoip_maxmind merges ASN data when ASNLookup is available', () => {
    const r = plugin.getGeoipMaxmind('192.48.85.146')
    assert.equal(r.asn, 64512)
    assert.equal(r.asnOrg, 'TarakaMail Test Network')
  })
})

import { describe, it } from 'node:test'

import { makePlugin } from '@tarakamail/test-fixtures'

import assert from 'node:assert/strict'

describe('parse_cymru', () => {
  const plugin = makePlugin('asn', { configDir: 'test' })
  plugin.load_asn_ini()

  const cases = [
    {
      input: '40431 | 208.75.176.0/21 | US | arin | 2007-03-02',
      expected: {
        asn: '40431',
        net: '208.75.176.0/21',
        country: 'US',
        assignor: 'arin',
        date: '2007-03-02',
      },
      desc: 'full record with date',
    },
    {
      input: '10290 | 12.129.48.0/24 | US | arin |',
      expected: {
        asn: '10290',
        net: '12.129.48.0/24',
        country: 'US',
        assignor: 'arin',
        date: '',
      },
      desc: 'missing date field',
    },
    {
      input: 'too | short',
      expected: undefined,
      desc: 'too few fields returns undefined',
    },
  ]

  for (const { input, expected, desc } of cases) {
    it(desc, () => {
      assert.deepEqual(plugin.parse_cymru(input), expected)
    })
  }
})

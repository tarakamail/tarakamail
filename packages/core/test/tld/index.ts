import { beforeAll, describe, it } from "vitest"
import * as assert from "node:assert/strict"
import tlds from "../../src/tld/index"
import fs from "node:fs"
const api = {}


beforeAll(async () => {
  await tlds.ready
})

describe('@tarakamail/core/tld', () => {
  it('api lists with reasonable qty', () => {
    assert.ok(tlds.publicSuffixList.size > 7000)
    assert.ok(tlds.topLevelTlds.size > 1000)
    assert.ok(tlds.twoLevelTlds.size > 5000)
    assert.ok(tlds.threeLevelTlds.size > 2000)
  })
})

const odTestCases = {
  null: [null, null],

  // Mixed case.
  COM: ['COM', null],
  'example.COM': ['example.COM', 'example.com'],
  'WwW.example.COM': ['WwW.example.COM', 'example.com'],

  // Leading dot.
  '.com': ['.com', null],
  '.example': ['.example', null],
  '.example.com': ['.example.com', null],
  '.example.example': ['.example.example', null],

  // Unlisted TLD.
  example: ['example', null],
  'example.example': ['example.example', null],

  // Listed, but non-Internet, TLD.
  local: ['local', null],
  'example.local': ['example.local', null],
  'b.example.local': ['b.example.local', null],
  'a.b.example.local': ['a.b.example.local', null],

  // TLD with only 1 rule.
  biz: ['biz', null],
  'domain.biz': ['domain.biz', 'domain.biz'],
  'b.domain.biz': ['b.domain.biz', 'domain.biz'],
  'a.b.domain.biz': ['a.b.domain.biz', 'domain.biz'],

  com: ['com', null],
  'example.com': ['example.com', 'example.com'],
  'b.example.com': ['b.example.com', 'example.com'],
  'a.b.example.com': ['a.b.example.com', 'example.com'],
  'uk.com': ['uk.com', null],
  'example.uk.com': ['example.uk.com', 'example.uk.com'],
  'b.example.uk.com': ['b.example.uk.com', 'example.uk.com'],
  'a.b.example.uk.com': ['a.b.example.uk.com', 'example.uk.com'],
  'test.ac': ['test.ac', 'test.ac'],

  // TLD with some 2-level rules.
  // TLD with only 1 (wildcard) rule.
  cy: ['cy', null],
  'ac.cy': ['ac.cy', null],
  'biz.cy': ['biz.cy', null],
  'com.cy': ['com.cy', null],

  // More complex TLD.
  jp: ['jp', null],
  'test.jp': ['test.jp', 'test.jp'],
  'www.test.jp': ['www.test.jp', 'test.jp'],
  'ac.jp': ['ac.jp', null],
  'test.ac.jp': ['test.ac.jp', 'test.ac.jp'],
  'www.test.ac.jp': ['www.test.ac.jp', 'test.ac.jp'],
  'kyoto.jp': ['kyoto.jp', null],
  'test.kyoto.jp': ['test.kyoto.jp', 'test.kyoto.jp'],
  'ide.kyoto.jp': ['ide.kyoto.jp', null],
  'b.ide.kyoto.jp': ['b.ide.kyoto.jp', 'b.ide.kyoto.jp'],
  'a.b.ide.kyoto.jp': ['a.b.ide.kyoto.jp', 'b.ide.kyoto.jp'],
  'c.kobe.jp': ['c.kobe.jp', null],
  'b.c.kobe.jp': ['b.c.kobe.jp', 'b.c.kobe.jp'],
  'a.b.c.kobe.jp': ['a.b.c.kobe.jp', 'b.c.kobe.jp'],
  'city.kobe.jp': ['city.kobe.jp', 'city.kobe.jp'],
  'www.city.kobe.jp': ['www.city.kobe.jp', 'city.kobe.jp'],

  // TLD with a wildcard rule and exceptions.
  ck: ['ck', null],
  'test.ck': ['test.ck', null],
  'b.test.ck': ['b.test.ck', 'b.test.ck'],
  'a.b.test.ck': ['a.b.test.ck', 'b.test.ck'],
  'www.ck': ['www.ck', 'www.ck'],
  'www.www.ck': ['www.www.ck', 'www.ck'],
  // US K12.
  us: ['us', null],
  'test.us': ['test.us', 'test.us'],
  'www.test.us': ['www.test.us', 'test.us'],
  'ak.us': ['ak.us', null],
  'test.ak.us': ['test.ak.us', 'test.ak.us'],
  'www.test.ak.us': ['www.test.ak.us', 'test.ak.us'],
  'k12.ak.us': ['k12.ak.us', null],
  'test.k12.ak.us': ['test.k12.ak.us', 'test.k12.ak.us'],
  'www.test.k12.ak.us': ['www.test.k12.ak.us', 'test.k12.ak.us'],

  // IDN labels.
  '食狮.com.cn': ['食狮.com.cn', '食狮.com.cn'],
  '食狮.公司.cn': ['食狮.公司.cn', '食狮.公司.cn'],
  'www.食狮.公司.cn': ['www.食狮.公司.cn', '食狮.公司.cn'],
  'shishi.公司.cn': ['shishi.公司.cn', 'shishi.公司.cn'],
  '公司.cn': ['公司.cn', null],
  '食狮.中国': ['食狮.中国', '食狮.中国'],
  'www.食狮.中国': ['www.食狮.中国', '食狮.中国'],
  'shishi.中国': ['shishi.中国', 'shishi.中国'],
  中国: ['中国', null],

  // Same as above, but punycoded.
  'xn--85x722f.com.cn': ['xn--85x722f.com.cn', '食狮.com.cn'],
  'xn--85x722f.xn--55qx5d.cn': ['xn--85x722f.xn--55qx5d.cn', '食狮.公司.cn'],
  'www.xn--85x722f.xn--55qx5d.cn': ['www.xn--85x722f.xn--55qx5d.cn', '食狮.公司.cn'],
  'shishi.xn--55qx5d.cn': ['shishi.xn--55qx5d.cn', 'shishi.公司.cn'],
  'xn--55qx5d.cn': ['xn--55qx5d.cn', null],
  'xn--fiqs8s': ['xn--fiqs8s', null],
  'atweek.xn--90aekg1c8b.xn--p1ai': ['atweek.xn--90aekg1c8b.xn--p1ai', 'зтъбги.рф'],
}

describe('get_organizational_domain, test suite', () => {
  for (const [descr, [input, expected]] of Object.entries(odTestCases)) {
    it(descr, () => {
      assert.equal(tlds.getOrganizationalDomain(input), expected)
    })
  }
})

const psTestCases = {
  com: ['com', true],
  'COM (uc)': ['COM', true],
  net: ['net', true],
  'co.uk': ['co.uk', true],
  org: ['org', true],
  edu: ['edu', true],
  gov: ['gov', true],
  empty: ['', false],
  null: ['', false],
}

describe('is_public_suffix', () => {
  for (const [descr, [input, expected]] of Object.entries(psTestCases)) {
    it(descr, () => {
      assert.equal(tlds.isPublicSuffix(input), expected)
    })
  }
})

describe('split_hostname', () => {
  it('splits on domain boundary', () => {
    const foo = tlds.splitHostname('host.sub1.sub2.domain.com')
    assert.equal(foo[0], 'host.sub1.sub2')
    assert.equal(foo[1], 'domain.com')
  })

  for (const level of [1, 2, 3]) {
    it(`splits on domain boundary, level ${level}`, () => {
      const foo = tlds.splitHostname('host.sub1.sub2.domain.com', level)
      assert.equal(foo[0], 'host.sub1.sub2')
      assert.equal(foo[1], 'domain.com')
    })
  }

  it('splits empty host on TLD only', () => {
    assert.deepEqual(tlds.splitHostname('com'), ['', 'com'])
  })

  it('splits a 3-level TLD', () => {
    assert.deepEqual(tlds.splitHostname('host.b.topica.com', 4), ['host', 'b.topica.com'])
  })

  it('splits a Unicode IDN hostname', () => {
    assert.deepEqual(tlds.splitHostname('www.домен.рф'), ['www', 'xn--d1acufc.xn--p1ai'])
  })

  it('splits a punycoded IDN hostname', () => {
    assert.deepEqual(tlds.splitHostname('www.xn--d1acufc.xn--p1ai'), ['www', 'xn--d1acufc.xn--p1ai'])
  })
})

describe('load_public_suffix_list reload', () => {
  it('drops entries that are no longer present afterAll reload', async () => {
    const sentinel = '___stale___.invalid'
    tlds.publicSuffixList.set(sentinel, [])
    assert.equal(tlds.publicSuffixList.has(sentinel), true)
    await tlds.loadPublicSuffixList()
    assert.equal(tlds.publicSuffixList.has(sentinel), false)
  })
})

describe('load_tld_files reload', () => {
  it('drops entries that are no longer present afterAll reload', async () => {
    const sentinel = '___stale_tld___'
    tlds.topLevelTlds.add(sentinel)
    tlds.twoLevelTlds.add(sentinel)
    tlds.threeLevelTlds.add(sentinel)
    await tlds.loadTldFiles()
    assert.equal(tlds.topLevelTlds.has(sentinel), false)
    assert.equal(tlds.twoLevelTlds.has(sentinel), false)
    assert.equal(tlds.threeLevelTlds.has(sentinel), false)
  })
})

describe('reload safety (best-effort, no throw)', () => {
  it('leaves PSL intact when file I/O fails', async () => {
    const sentinel = '___kept_psl___'
    tlds.publicSuffixList.set(sentinel, [])
    const beforeAll = tlds.publicSuffixList

        const orig = fs.createReadStream
    fs.createReadStream = () => {
      throw new Error('synthetic I/O failure')
    }
    try {
      await tlds.loadPublicSuffixList()
    } finally {
      fs.createReadStream = orig
    }

    assert.equal(tlds.publicSuffixList, beforeAll)
    assert.equal(tlds.publicSuffixList.has(sentinel), true)
    tlds.publicSuffixList.delete(sentinel)
  })

  it('leaves TLD sets intact when file I/O fails', async () => {
    const sentinel = '___kept_tld___'
    tlds.topLevelTlds.add(sentinel)
    const beforeAll = tlds.topLevelTlds

        const orig = fs.createReadStream
    fs.createReadStream = () => {
      throw new Error('synthetic I/O failure')
    }
    try {
      await tlds.loadTldFiles()
    } finally {
      fs.createReadStream = orig
    }

    assert.equal(tlds.topLevelTlds, beforeAll)
    assert.equal(tlds.topLevelTlds.has(sentinel), true)
    tlds.topLevelTlds.delete(sentinel)
  })

  it('skips PSL reload when size drifts > 10%', async () => {
    const saved = tlds.publicSuffixList
    tlds.publicSuffixList = new Map([['only.example', []]])
    try {
      await tlds.loadPublicSuffixList()
      assert.equal(tlds.publicSuffixList.size, 1, 'skipped reload must not mutate')
    } finally {
      tlds.publicSuffixList = saved
    }
  })

  it('skips TLD reload when size drifts > 10%', async () => {
    const saved = tlds.topLevelTlds
    tlds.topLevelTlds = new Set(['only-one'])
    try {
      await tlds.loadTldFiles()
      assert.equal(tlds.topLevelTlds.size, 1, 'skipped reload must not mutate')
    } finally {
      tlds.topLevelTlds = saved
    }
  })
})

describe('asParts', () => {
  const testCases = [
    {
      host: 'host.sub1.sub2.domain.com',
      part: { tld: 'com', org: 'domain', host: 'host.sub1.sub2' },
    },
    {
      host: 'bbc.co.uk',
      part: { tld: 'co.uk', org: 'bbc', host: '' },
    },
    {
      host: 'www.bbc.co.uk',
      part: { tld: 'co.uk', org: 'bbc', host: 'www' },
    },
    {
      host: 'com',
      part: { tld: 'com', org: '', host: '' },
    },
  ]

  for (const { host, part } of testCases) {
    it(`returns ${host} as parts`, () => {
      assert.deepEqual(tlds.asParts(host), part)
    })
  }
})

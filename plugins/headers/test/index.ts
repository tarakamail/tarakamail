import { cont as CONT, delay as DELAY, deny as DENY, denydisconnect as DENYDISCONNECT, denysoft as DENYSOFT, denysoftdisconnect as DENYSOFTDISCONNECT, disconnect as DISCONNECT, ok as OK } from '@tarakamail/core/constants'
import { describe, it, beforeEach } from 'vitest'
import * as addressParser from '@tarakamail/core/address'
import { Address } from '@tarakamail/core/address'
import { makeConnection, makePlugin } from '@tarakamail/test-fixtures'
import assert from 'node:assert'

import constants from '@tarakamail/core/constants'
import tlds from '@tarakamail/core/tld'

const testState = {}
// node.js built-in modules

// npm modules

// start of tests
//    assert: https://nodejs.org/api/assert.html
//    vitest: https://nodejs.org/api/test.html

let plugin, connection

beforeEach(() => {
  plugin = makePlugin('haraka-plugin-headers')

  plugin.addrparser = addressParser

  connection = makeConnection({ withTxn: true })
})

describe('haraka-plugin-headers', () => {
  it('loads', () => {
    assert.ok(plugin)
  })
})

describe('load_headers_ini', () => {
  it('loads headers.ini from config/headers.ini', () => {
    plugin.loadHeadersIni()
    // console.log(plugin.cfg);
    assert.ok(plugin.cfg)
  })

  it('initializes enabled boolean', () => {
    plugin.loadHeadersIni()
    assert.equal(plugin.cfg.check.duplicateSingular, true)
  })
})

describe('user_agent', () => {
  it('none', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    plugin.cfg.check.userAgent = true
    plugin.userAgent(() => {
      const r = connection.transaction.results.get(plugin)
      assert.equal(/UA/.test(r.fail), true)
      assert.equal(/UA/.test(r.pass), false)
      done()
    }, connection)

}))

  it('thunderbird', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    plugin.cfg.check.userAgent = true
    connection.transaction.header.addEnd('User-Agent', 'Thunderbird')
    plugin.userAgent(() => {
      const r = connection.transaction.results.get(plugin)
      // console.log(r)
      assert.equal(true, /UA/.test(r.pass))
      assert.equal(false, /UA/.test(r.fail))
      done()
    }, connection)

}))

  it('X-mailer', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    plugin.cfg.check.userAgent = true
    connection.transaction.header.addEnd('X-Mailer', 'Apple Mail')
    plugin.userAgent(() => {
      const r = connection.transaction.results.get(plugin)
      assert.equal(true, /UA/.test(r.pass))
      assert.equal(false, /UA/.test(r.fail))
      done()
    }, connection)

}))
})

describe('direct_to_mx', () => {
  it('auth user', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    connection.notes.authUser = 'test@example.com'
    plugin.cfg.check.directToMx = true
    plugin.directToMx(() => {
      const r = connection.transaction.results.get(plugin)
      assert.equal(true, /^direct-to-mx/.test(r.skip))
      assert.equal(false, /^direct-to-mx/.test(r.pass))
      assert.equal(false, /^direct-to-mx/.test(r.fail))
      done()
    }, connection)

}))

  it('received 0', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    plugin.cfg.check.directToMx = true
    plugin.directToMx(() => {
      const r = connection.transaction.results.get(plugin)
      assert.equal(true, /^direct-to-mx/.test(r.fail))
      assert.equal(false, /^direct-to-mx/.test(r.pass))
      assert.equal(false, /^direct-to-mx/.test(r.skip))
      done()
    }, connection)

}))
  it('received 1', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    plugin.cfg.check.directToMx = true
    connection.transaction.header.addEnd('Received', 'blah')
    plugin.directToMx(() => {
      const r = connection.transaction.results.get(plugin)
      assert.equal(true, /^direct-to-mx/.test(r.fail))
      done()
    }, connection)

}))
  it('received 2', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    plugin.cfg.check.directToMx = true
    connection.transaction.header.addEnd('Received', 'blah1')
    connection.transaction.header.addEnd('Received', 'blah2')
    plugin.directToMx(() => {
      const r = connection.transaction.results.get(plugin)
      assert.equal(true, /^direct-to-mx/.test(r.pass))
      assert.equal(false, /^direct-to-mx/.test(r.fail))
      assert.equal(false, /^direct-to-mx/.test(r.skip))
      done()
    }, connection)

}))
})

describe('from_match', () => {
  it('match bare', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    plugin.cfg.check.fromMatch = true
    connection.transaction.mailFrom = new Address('<test@example.com>')
    connection.transaction.header.addEnd('From', 'test@example.com')
    plugin.fromMatch(() => {
      const r = connection.transaction.results.get(plugin)
      assert.notEqual(-1, r.pass.indexOf('from_match'))
      done()
    }, connection)

}))
  it('match typical', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    plugin.cfg.check.fromMatch = true
    connection.transaction.mailFrom = new Address('<test@example.com>')
    connection.transaction.header.addEnd('From', '"Test User" <test@example.com>')
    plugin.fromMatch(() => {
      const r = connection.transaction.results.get(plugin)
      assert.notEqual(-1, r.pass.indexOf('from_match'))
      done()
    }, connection)

}))
  it('match unquoted', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    plugin.cfg.check.fromMatch = true
    connection.transaction.mailFrom = new Address('<test@example.com>')
    connection.transaction.header.addEnd('From', 'Test User <test@example.com>')
    plugin.fromMatch(() => {
      const r = connection.transaction.results.get(plugin)
      assert.notEqual(-1, r.pass.indexOf('from_match'))
      done()
    }, connection)

}))

  it('mismatch', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    plugin.cfg.check.fromMatch = true
    connection.transaction.mailFrom = new Address('<test@example.com>')
    connection.transaction.header.addEnd('From', 'test@example.net')
    // console.log(testState.connection.transaction.results);
    plugin.fromMatch(() => {
      const r = connection.transaction.results.get(plugin)
      assert.equal(true, /^from_match/.test(r.fail))
      done()
    }, connection)

}))
})

describe('mailing_list', () => {
  it('ezmlm true', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    plugin.cfg.check.mailingList = true
    connection.transaction.header.addEnd('Mailing-List', 'blah blah: run by ezmlm')
    plugin.mailingList(() => {
      const r = connection.transaction.results.get(plugin)
      assert.equal(true, /ezmlm/.test(r.pass))
      assert.equal(0, r.fail.length)
      done()
    }, connection)

}))
  it('ezmlm false', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    plugin.cfg.check.mailingList = true
    connection.transaction.header.addEnd('Mailing-List', 'blah blah random header tokens')
    plugin.mailingList(() => {
      const r = connection.transaction.results.get(plugin)
      assert.equal(r.pass.length, 0)
      assert.equal(true, /not/.test(r.msg))
      done()
    }, connection)

}))
  it('yahoogroups', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    plugin.cfg.check.mailingList = true
    connection.transaction.header.addEnd('Mailing-List', 'blah blah such-and-such@yahoogroups.com email list')
    plugin.mailingList(() => {
      const r = connection.transaction.results.get(plugin)
      assert.equal(true, /yahoogroups/.test(r.pass))
      done()
    }, connection)

}))
  it('majordomo', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    plugin.cfg.check.mailingList = true
    connection.transaction.header.addEnd('Sender', 'owner-blah-blah whatcha')
    plugin.mailingList(() => {
      const r = connection.transaction.results.get(plugin)
      assert.equal(true, /majordomo/.test(r.pass))
      done()
    }, connection)

}))
  it('mailman', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    connection.transaction.header.addEnd('X-Mailman-Version', 'owner-blah-blah whatcha')
    plugin.cfg.check.mailingList = true
    plugin.mailingList(() => {
      const r = connection.transaction.results.get(plugin)
      assert.equal(true, /mailman/.test(r.pass))
      done()
    }, connection)

}))
  it('majordomo v', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    plugin.cfg.check.mailingList = true
    connection.transaction.header.addEnd('X-Majordomo-Version', 'owner-blah-blah whatcha')
    plugin.mailingList(() => {
      const r = connection.transaction.results.get(plugin)
      assert.equal(true, /majordomo/.test(r.pass))
      done()
    }, connection)

}))
  it('google groups', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    plugin.cfg.check.mailingList = true
    connection.transaction.header.addEnd('X-Google-Loop', 'blah-blah whatcha')
    plugin.mailingList(() => {
      const r = connection.transaction.results.get(plugin)
      assert.equal(true, /googlegroups/.test(r.pass))
      done()
    }, connection)

}))
})

describe('delivered_to', () => {
  it('disabled', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    plugin.cfg.check.deliveredTo = false
    plugin.deliveredTo(function (res, msg) {
      assert.equal(undefined, res)
      assert.equal(undefined, msg)
      done()
    }, connection)

}))

  it('header not present', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    plugin.cfg.check.deliveredTo = true
    plugin.deliveredTo(function (res, msg) {
      assert.equal(undefined, res)
      assert.equal(undefined, msg)
      done()
    }, connection)

}))

  it('no recipient match', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    plugin.cfg.check.deliveredTo = true
    // testState.connection.transaction.mail_from = new Address('<test@example.com>');
    connection.transaction.header.addEnd('Delivered-To', 'user@example.com')
    plugin.deliveredTo(function (res, msg) {
      assert.equal(undefined, res)
      assert.equal(undefined, msg)
      done()
    }, connection)

}))

  it('recipient match', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    plugin.cfg.check.deliveredTo = true
    // testState.connection.transaction.mail_from = new Address('<test@example.com>');
    connection.transaction.header.addEnd('Delivered-To', 'user@example.com')
    connection.transaction.rcptTo.push(new Address('user@example.com'))
    plugin.deliveredTo(function (res, msg) {
      assert.equal(DENY, res)
      assert.equal('Invalid Delivered-To header content', msg)
      done()
    }, connection)

}))

  it('recipient match, reject disabled', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    plugin.cfg.check.deliveredTo = true
    plugin.cfg.reject.deliveredTo = false
    // testState.connection.transaction.mail_from = new Address('<test@example.com>');
    connection.transaction.header.addEnd('Delivered-To', 'user@example.com')
    connection.transaction.rcptTo.push(new Address('user@example.com'))
    plugin.deliveredTo(function (res, msg) {
      assert.equal(undefined, res)
      assert.equal(undefined, msg)
      done()
    }, connection)

}))
})

describe('has_auth_match', () => {
  it('detects an absense of auth data', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    assert.equal(plugin.hasAuthMatch('test.com', connection), false)
    done()

}))

  it('detects a passed SPF auth', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    connection.transaction.results.add({ name: 'spf' }, { pass: 'test.com' })
    assert.equal(plugin.hasAuthMatch('test.com', connection), true)
    done()

}))

  it('detects a passed DKIM auth (notes)', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    connection.transaction.notes.dkimResults = [{ result: 'pass', domain: 'test.com' }]
    assert.equal(plugin.hasAuthMatch('test.com', connection), true)
    done()

}))

  it('detects a passed DKIM auth (results)', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    connection.transaction.results.add({ name: 'dkim' }, { pass: 'test.com' })
    assert.equal(plugin.hasAuthMatch('test.com', connection), true)
    done()

}))
})

describe('from_phish', () => {
  it('passes mfrom match', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    connection.transaction.mailFrom = new Address('<test@example.com>')
    connection.transaction.header.addEnd('From', '"Test User" <test@example.com>')
    plugin.fromPhish(() => {
      const r = connection.transaction.results.get(plugin)
      // console.log(r)
      assert.equal(true, r.pass.includes('from_phish'))
      done()
    }, connection)

}))

  it('fails when amazon is in the From display name and not envelope sender', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    connection.transaction.mailFrom = new Address('<test@example.com>')
    connection.transaction.header.addEnd('From', 'Amazon <test@ayodongbanyak08.com>')
    plugin.fromPhish(() => {
      const r = connection.transaction.results.get(plugin)
      // console.log(r)
      assert.equal(r.fail.length, 1)
      done()
    }, connection)

}))

  it('passes dkim match', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    // testState.plugin.cfg.check.from_phish=true;
    connection.transaction.mailFrom = new Address(
      '<01010173e2d51ce9-fda858da-b513-412f-b03b-6db12012417e-000000@us-west-2.amazonses.com>',
    )
    connection.transaction.header.addEnd('From', 'Amazon Business <no-reply@business.amazon.com>')
    connection.transaction.results.add({ name: 'dkim' }, { pass: ['business.amazon.com', 'amazonses.com'] })
    plugin.fromPhish(() => {
      const r = connection.transaction.results.get(plugin)
      assert.deepEqual(r.fail, [])
      assert.deepEqual(r.pass, ['from_phish'])
      done()
    }, connection)

}))

  const testCases = [
    {
      description: 'allows messages when no commonly abused names configured',
      from: 'Costco Support <spam@spammer.com>',
      expectedCode: undefined,
      setup: function (connection, plugin) {
        plugin.phishTargets = []
      },
    },
    {
      description: 'rejects when costco in header from but domain is not costco.com',
      from: 'Costco Support <spam@spammer.com>',
      expectedCode: constants.DENY,
      assertMsg: (msg) => {
        assert.ok(msg.includes('impersonate'))
      },
    },
    {
      description: 'rejects lookalike patterns like c0stc0 in header from',
      from: 'C0stc0 Support <spam@spammer.com>',
      expectedCode: constants.DENY,
      assertMsg: (msg) => {
        assert.ok(msg.includes('impersonate'))
      },
    },
    {
      description: 'allows when costco in header domain is costco.com',
      from: 'Costco Support <noreply@costco.com>',
      expectedCode: undefined,
    },
    {
      description: 'allows when costco in header domain is subdomain of costco.com',
      from: 'Costco Support <noreply@mail.costco.com>',
      expectedCode: undefined,
    },
    {
      description: 'allows messages without abused names',
      from: 'John Doe <john@example.com>',
      expectedCode: undefined,
    },
    {
      description: 'is case-insensitive when checking abused names',
      from: 'COSTCO Support <spam@spammer.com>',
      expectedCode: constants.DENY,
    },
    {
      description: 'rejects paypal abuse',
      from: 'PayPal Security <noreply@phishing.com>',
      expectedCode: constants.DENY,
      assertMsg: (msg) => {
        assert.ok(msg.includes('paypal.com'))
      },
    },
    {
      description: 'avoids false positives with substring matches',
      from: 'John Doe <purchase@example.com>',
      expectedCode: undefined,
      comment: '"purchase" contains "chase" but should not be flagged',
    },
    {
      description: 'avoids false positives with domain names',
      from: 'Support <support@tamazon.com>',
      expectedCode: undefined,
      comment: '"tamazon.com" contains "amazon" but should not be flagged in domain',
    },
    {
      description: 'handles complex email address formats',
      from: '"Costco Support Team" <spam@spammer.com>',
      expectedCode: constants.DENY,
      assertMsg: (msg) => {
        assert.ok(msg.includes('costco.com'))
      },
      comment: 'Test with quoted display name',
    },
  ]

  for (const testCase of testCases) {
    it(testCase.description, () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
      if (!plugin.cfg) plugin.cfg = {}
      if (!plugin.cfg.reject) plugin.cfg.reject = {}
      plugin.cfg.reject.fromPhish = true

      if (testCase.setup) testCase.setup(connection, plugin)

      connection.transaction.header.add('From', testCase.from)

      plugin.fromPhish((code, msg) => {
        assert.equal(code, testCase.expectedCode)

        if (testCase.assertMsg) testCase.assertMsg(msg)

        done()
      }, connection)

}))
  }
})

describe('duplicate_singular', () => {
  it('passes when singular headers are unique', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    connection.transaction.addHeader('Subject', 'hi')
    plugin.duplicateSingular((code) => {
      assert.equal(code, undefined)
      assert.ok(connection.transaction.results.get(plugin).pass.includes('duplicate'))
      done()
    }, connection)

}))

  it('records a failure for a duplicated singular header', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    connection.transaction.addHeader('Subject', 'one')
    connection.transaction.addHeader('Subject', 'two')
    plugin.cfg.reject.duplicateSingular = false
    plugin.duplicateSingular((code) => {
      assert.equal(code, undefined)
      assert.ok(connection.transaction.results.get(plugin).fail.includes('duplicate:Subject'))
      done()
    }, connection)

}))

  it('DENYs a duplicated singular header when configured', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    connection.transaction.addHeader('From', 'a@b.com')
    connection.transaction.addHeader('From', 'c@d.com')
    plugin.cfg.reject.duplicateSingular = true
    plugin.duplicateSingular((code, msg) => {
      assert.equal(code, constants.DENY)
      assert.match(msg, /Only one From header/)
      done()
    }, connection)

}))
})

describe('missing_required', () => {
  it('passes when required headers are present', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    connection.transaction.addHeader('Date', new Date().toUTCString())
    connection.transaction.addHeader('From', 'a@b.com')
    plugin.missingRequired((code) => {
      assert.equal(code, undefined)
      assert.ok(connection.transaction.results.get(plugin).pass.includes('missing'))
      done()
    }, connection)

}))

  it('DENYs when a required header is missing and reject is on', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    connection.transaction.addHeader('From', 'a@b.com') // no Date
    plugin.cfg.reject.missingRequired = true
    plugin.missingRequired((code, msg) => {
      assert.equal(code, constants.DENY)
      assert.match(msg, /Required header 'Date' missing/)
      done()
    }, connection)

}))

  it('only records a failure when reject is off', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    connection.transaction.addHeader('From', 'a@b.com') // no Date
    plugin.cfg.reject.missingRequired = false
    plugin.missingRequired((code) => {
      assert.equal(code, undefined)
      assert.ok(connection.transaction.results.get(plugin).fail.includes('missing:Date'))
      done()
    }, connection)

}))
})

describe('invalid_return_path', () => {
  it('passes when no Return-Path is present', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    plugin.invalidReturnPath((code) => {
      assert.equal(code, undefined)
      assert.ok(connection.transaction.results.get(plugin).pass.includes('Return-Path'))
      done()
    }, connection)

}))

  it('strips Return-Path on inbound mail', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    connection.transaction.addHeader('Return-Path', '<a@b.com>')
    connection.relaying = false
    plugin.invalidReturnPath((code) => {
      assert.equal(code, undefined)
      assert.equal(connection.transaction.header.get('Return-Path'), '')
      done()
    }, connection)

}))

  it('DENYs outbound mail carrying a Return-Path when configured', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    connection.transaction.addHeader('Return-Path', '<a@b.com>')
    connection.relaying = true
    plugin.cfg.reject.invalidReturnPath = true
    plugin.invalidReturnPath((code, msg) => {
      assert.equal(code, constants.DENY)
      assert.match(msg, /must not have a Return-Path/)
      done()
    }, connection)

}))

  it('only flags outbound Return-Path when reject is off', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    connection.transaction.addHeader('Return-Path', '<a@b.com>')
    connection.relaying = true
    plugin.cfg.reject.invalidReturnPath = false
    plugin.invalidReturnPath((code) => {
      assert.equal(code, undefined)
      assert.ok(connection.transaction.results.get(plugin).fail.includes('Return-Path'))
      done()
    }, connection)

}))
})

describe('invalid_date', () => {
  const daysFromNow = (n) => new Date(Date.now() + n * 24 * 3600 * 1000).toUTCString()

  it('passes with no Date header', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    plugin.invalidDate((code) => {
      assert.equal(code, undefined)
      done()
    }, connection)

}))

  it('passes a sane Date', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    connection.transaction.addHeader('Date', new Date().toUTCString())
    plugin.invalidDate((code) => {
      assert.equal(code, undefined)
      assert.ok(connection.transaction.results.get(plugin).pass.includes('invalid_date'))
      done()
    }, connection)

}))

  it('DENYs a Date too far in the future', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    connection.transaction.addHeader('Date', daysFromNow(30))
    plugin.cfg.reject.invalidDate = true
    plugin.invalidDate((code, msg) => {
      assert.equal(code, constants.DENY)
      assert.match(msg, /too far in the future/)
      done()
    }, connection)

}))

  it('DENYs a Date too far in the past', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    connection.transaction.addHeader('Date', daysFromNow(-60))
    plugin.cfg.reject.invalidDate = true
    plugin.invalidDate((code, msg) => {
      assert.equal(code, constants.DENY)
      assert.match(msg, /too old/)
      done()
    }, connection)

}))

  it('only flags a bad Date when reject is off', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    connection.transaction.addHeader('Date', daysFromNow(30))
    plugin.cfg.reject.invalidDate = false
    plugin.invalidDate((code) => {
      assert.equal(code, undefined)
      assert.ok(connection.transaction.results.get(plugin).fail.includes('invalid_date(future)'))
      done()
    }, connection)

}))

  it('only flags an old Date when reject is off', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    connection.transaction.addHeader('Date', daysFromNow(-60))
    plugin.cfg.reject.invalidDate = false
    plugin.invalidDate((code) => {
      assert.equal(code, undefined)
      assert.ok(connection.transaction.results.get(plugin).fail.includes('invalid_date(past)'))
      done()
    }, connection)

}))

  it('flags an unparseable Date as fail rather than passing', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    connection.transaction.addHeader('Date', 'not a real date')
    plugin.cfg.reject.invalidDate = false
    plugin.invalidDate((code) => {
      assert.equal(code, undefined)
      const r = connection.transaction.results.get(plugin)
      assert.ok(r.fail.includes('invalid_date(unparseable)'))
      assert.equal(r.pass.includes('invalid_date'), false)
      done()
    }, connection)

}))

  it('DENYs an unparseable Date when reject is on', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    connection.transaction.addHeader('Date', 'not a real date')
    plugin.cfg.reject.invalidDate = true
    plugin.invalidDate((code, msg) => {
      assert.equal(code, constants.DENY)
      assert.match(msg, /could not be parsed/)
      done()
    }, connection)

}))
})

describe('normalize_lookalikes', () => {
  it('maps homoglyph digits/symbols back to letters', () => {
    assert.equal(plugin.normalizeLookalikes('4M4Z0N'), 'amazon')
    assert.equal(plugin.normalizeLookalikes('PayPa|'), 'paypal')
    assert.equal(plugin.normalizeLookalikes('g$5'), 'gss')
  })
})

describe('has_fcrdns_match', () => {

  it('false without fcrdns results', () => {
    assert.equal(plugin.hasFcrdnsMatch('example.com', connection), false)
  })

  it('true when fcrdns org-domain matches the sender', async () => {
    await tlds.ready
    connection.results.add({ name: 'fcrdns' }, { fcrdns: 'mail.example.com' })
    assert.equal(plugin.hasFcrdnsMatch('example.com', connection), true)
  })

  it('false when fcrdns org-domain differs', async () => {
    await tlds.ready
    connection.results.add({ name: 'fcrdns' }, { fcrdns: 'mail.other.com' })
    assert.equal(plugin.hasFcrdnsMatch('example.com', connection), false)
  })
})

describe('from_match edge cases', () => {

  it('fails when there is no envelope sender', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    connection.transaction.header.addEnd('From', 'a@b.com')
    plugin.fromMatch(() => {
      assert.ok(connection.transaction.results.get(plugin).fail.includes('from_match(null)'))
      done()
    }, connection)

}))

  it('fails when the From header is missing', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    connection.transaction.mailFrom = new Address('<test@example.com>')
    plugin.fromMatch(() => {
      assert.ok(connection.transaction.results.get(plugin).fail.includes('from_match(missing)'))
      done()
    }, connection)

}))

  it('passes on an organizational-domain match', async () => {
    await tlds.ready
    connection.transaction.mailFrom = new Address('<bounce@example.com>')
    connection.transaction.header.addEnd('From', 'news@mail.example.com')
    await new Promise((resolve) =>
      plugin.fromMatch(() => {
        const pass = connection.transaction.results.get(plugin).pass
        assert.ok(pass.some((p) => p.startsWith('from_match(domain')))
        resolve()
      }, connection),
    )
  })

  it('credits helo when helo_host has the from-domain as a suffix', async () => {
    await tlds.ready
    connection.transaction.mailFrom = new Address('<bounce@example.com>')
    connection.transaction.header.addEnd('From', 'news@mail.example.com')
    connection.results.add({ name: 'helo.checks' }, { heloHost: 'mta.example.com' })
    await new Promise((resolve) =>
      plugin.fromMatch(() => {
        const pass = connection.transaction.results.get(plugin).pass
        assert.ok(
          pass.some((p) => p.includes('helo')),
          `helo not credited; got ${JSON.stringify(pass)}`,
        )
        resolve()
      }, connection),
    )
  })

  it('does not credit helo when helo_host literally contains "msg_dom"', async () => {
    await tlds.ready
    connection.transaction.mailFrom = new Address('<bounce@example.com>')
    connection.transaction.header.addEnd('From', 'news@mail.example.com')
    connection.results.add({ name: 'helo.checks' }, { heloHost: 'mta.msg_dom' })
    await new Promise((resolve) =>
      plugin.fromMatch(() => {
        const pass = connection.transaction.results.get(plugin).pass
        assert.ok(!pass.some((p) => p.includes('helo')), `helo wrongly credited; got ${JSON.stringify(pass)}`)
        resolve()
      }, connection),
    )
  })

  it('credits fcrdns when fcrdns has the from-domain as a suffix', async () => {
    await tlds.ready
    connection.transaction.mailFrom = new Address('<bounce@example.com>')
    connection.transaction.header.addEnd('From', 'news@mail.example.com')
    connection.results.add({ name: 'fcrdns' }, { fcrdns: 'mta.example.com' })
    await new Promise((resolve) =>
      plugin.fromMatch(() => {
        const pass = connection.transaction.results.get(plugin).pass
        assert.ok(
          pass.some((p) => p.includes('fcrdns')),
          `fcrdns not credited; got ${JSON.stringify(pass)}`,
        )
        resolve()
      }, connection),
    )
  })
})

describe('has_auth_match', () => {
  it('escapes domain dots so multi-dot domains match literally', () => {
    // Without full escaping, 'example.co.uk' as a regex would match 'exampleXco.uk'.
    connection.transaction.results.add({ name: 'spf' }, { pass: 'exampleXcoXuk' })
    assert.equal(plugin.hasAuthMatch('example.co.uk', connection), false)
  })
})

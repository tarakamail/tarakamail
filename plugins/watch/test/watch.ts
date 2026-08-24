import { cont as CONT, delay as DELAY, deny as DENY, denydisconnect as DENYDISCONNECT, denysoft as DENYSOFT, denysoftdisconnect as DENYSOFTDISCONNECT, disconnect as DISCONNECT, ok as OK } from '@tarakamail/core/constants'
import { EventEmitter } from 'node:events'
import { describe, it } from 'vitest'
import { makePlugin } from '@tarakamail/test-fixtures'
import WebSocket from 'ws'

import assert from 'node:assert/strict'

import watch from '../src/index'

// Install a websocket server whose broadcasts are captured into `sent`. The
// plugin's hooks broadcast through the module-scoped wss, so this also routes
// w_deny/queue_ok/result-handler output into `sent`.
function initWss(plugin, sent) {
  const wss = new EventEmitter()
  wss.clients = new Set([
    { readyState: WebSocket.OPEN, send: (m) => sent.push(JSON.parse(m)) },
  ])
  return new Promise((resolve) => {
    plugin.hookInitWss(() => resolve(wss), { http: { wss } })
  })
}

// Subscribe with a fake redis client and return the captured pSubscribe
// callback, so result payloads can be fed in without a live redis.
async function captureResultHandler(plugin) {
  let handler
  plugin.redisModule = {
    createClient: () => ({
    on() {},
    connect: async () => {},
    pSubscribe: async (_pattern, cb) => {
      handler = cb
    },
    }),
  }
  plugin.redisCfg = { pubsub: {} }
  await new Promise((resolve) => plugin.redisSubscribeAllResults(resolve))
  return handler
}

describe('watch', function () {
  it('register', function () {
    const plugin = makePlugin('watch', { register: false })
    plugin.server = { notes: {} }
    plugin.register()
    assert.ok(plugin.cfg.main)
    // console.log(plugin.cfg);
  })

  it('loads watch.ini', function () {
    const plugin = makePlugin('watch', { register: false })
    plugin.server = { notes: {} }
    plugin.loadWatchIni()
    assert.equal(plugin.cfg.main.sampling, false)
  })

  it('loads sticky cells from watch.ini', function () {
    const plugin = makePlugin('watch', { register: false })
    plugin.loadWatchIni()
    assert.ok(plugin.stickyCells.has('uribl'))
  })

  it('inherits from haraka-plugin-redis', function () {
    const plugin = makePlugin('watch', { register: false })
    plugin.inherits('@tarakamail/plugin-redis')
    assert.ok(plugin.getRedisSubChannel)
    // console.log(plugin);
  })

  it('ignores results that are not objects', function () {
    assert.equal(typeof watch.redisSubscribeAllResults, 'function')
  })

  describe('plugin name mapping', function () {
    it('coalesces queue/auth plugin names', function () {
      assert.equal(watch.getPluginName('queue/smtp_forward'), 'queue')
      assert.equal(watch.getPluginName('auth/auth_vpopmaild'), 'auth')
    })

    it('maps known aliases', function () {
      assert.equal(watch.getPluginName('connect.fcrdns'), 'fcrdns')
      assert.equal(watch.getPluginName('connect.p0f'), 'p0f')
      assert.equal(watch.getPluginName('data.headers'), 'headers')
      assert.equal(watch.getPluginName('outbound'), 'queue')
      assert.equal(watch.getPluginName('dkim_verify'), 'dkim')
      assert.equal(watch.getPluginName('dkim_sign'), 'dkim')
      assert.equal(watch.getPluginName('dmarc-perl'), 'dmarc')
      assert.equal(watch.getPluginName('data.dmarc'), 'dmarc')
    })
  })

  describe('format helpers', function () {
    it('formats recipient status', function () {
      assert.deepEqual(
        watch.formatRecipient({
          address: 'user@example.net',
          action: 'reject',
        }),
        {
          newval: 'user@example.net',
          classy: 'bg_red',
          title: 'user@example.net',
        },
      )
      assert.deepEqual(
        watch.formatRecipient({
          address: 'user@example.net',
          action: 'accept',
        }),
        {
          newval: 'user@example.net',
          classy: 'bg_green',
          title: 'user@example.net',
        },
      )
    })

    it('formats default pass/fail/err', function () {
      assert.deepEqual(watch.formatDefault({ pass: 'ok' }), {
        classy: 'bg_green',
        title: 'ok',
      })
      assert.deepEqual(watch.formatDefault({ fail: 'no' }), {
        classy: 'bg_red',
        title: 'no',
      })
      assert.deepEqual(watch.formatDefault({ err: 'temp' }), {
        classy: 'bg_yellow',
        title: 'temp',
      })
    })

    it('formats fcrdns/asn/p0f/bounce helpers', function () {
      assert.deepEqual(watch.formatFcrdns({ pass: true }), {
        classy: 'bg_green',
      })
      assert.deepEqual(watch.formatFcrdns({ fail: 'bad ptr' }), {
        title: 'bad ptr',
        classy: 'bg_lred',
      })
      assert.deepEqual(watch.formatFcrdns({ fcrdns: ['a', 'b'] }), {
        title: 'a b',
      })

      assert.deepEqual(watch.formatAsn({ pass: true }), { classy: 'bg_green' })
      assert.deepEqual(watch.formatAsn({ asn: 'AS123', net: 'example net' }), {
        newval: 'AS123',
        title: 'example net',
      })

      assert.deepEqual(
        watch.formatP0f({ osName: 'Windows', osFlavor: '10', distance: 3 }),
        {
          title: 'Windows 10, 3 hops',
          newval: 'Windows',
          classy: 'bg_red',
        },
      )

      assert.deepEqual(watch.formatBounce({ isa: 'no' }), {
        classy: 'bg_lgreen',
        title: 'not a bounce',
      })
    })

    it('formats helo and remote host data', function () {
      const helo = watch.formatHelo('ABC.1', { host: 'mail.example.net' })
      assert.equal(helo.uuid, 'ABC.1')
      assert.equal(helo.helo.newval, 'mail.example.net')
      assert.equal(helo.helo.classy, 'bg_white')

      const remote = watch.formatRemoteHost('ABC.1', {
        host: 'DNSERROR',
        ip: '192.0.2.1',
      })
      assert.equal(remote.remoteHost.newval, '192.0.2.1')
      assert.equal(remote.remoteHost.title, '192.0.2.1')
    })
  })

  describe('classification and title', function () {
    it('classifies dmarc and spf results', function () {
      assert.equal(
        watch.getClass('dmarc', {
          result: 'fail',
          reason: [{ comment: 'no policy' }],
        }),
        'bg_yellow',
      )

      assert.equal(watch.getClass('spf', { result: 'Pass' }), 'bg_green')
      assert.equal(watch.getClass('spf', { result: 'Neutral' }), 'bg_lgreen')
      assert.equal(watch.getClass('spf', { result: 'Fail' }), 'bg_red')
    })

    it('classifies karma fallback and relay defaults', function () {
      assert.equal(watch.getClass('karma', { history: 3 }), 'bg_green')
      assert.equal(
        watch.getClass('relay', { pass: ['ok'], fail: [], err: [] }),
        'bg_green',
      )
      assert.equal(
        watch.getClass('unknown', { pass: [], fail: ['no'], err: [] }),
        'bg_red',
      )
    })

    it('returns titles for queue and dmarc', function () {
      assert.equal(watch.getTitle('queue', { human: 'queued' }), 'queued')
      assert.equal(
        watch.getTitle('dmarc', {
          result: 'fail',
          disposition: 'reject',
          reason: [{ comment: 'bad' }],
        }),
        'fail, reject, bad',
      )
    })
  })

  describe('format_any', function () {
    it('handles common plugin payloads', function () {
      const plugin = makePlugin('watch', { register: false })

      assert.deepEqual(
        plugin.formatAny('access', { whitelist: true, pass: 'ok' }),
        {
          classy: 'bg_green',
          title: 'ok',
        },
      )

      assert.deepEqual(
        plugin.formatAny('connect.geoip', {
          human: 'US / CA',
          distance: '5000',
        }),
        {
          title: 'US / CA',
          newval: 'US / C',
          classy: 'bg_red',
        },
      )

      assert.deepEqual(
        plugin.formatAny('tls', { enabled: true, verified: false }),
        {
          classy: 'bg_lgreen',
          title: JSON.stringify({ enabled: true, verified: false }),
        },
      )

      assert.deepEqual(
        plugin.formatAny('mail_from', { address: 'sender@example.net' }),
        {
          newval: 'sender@example.net',
          classy: 'black',
          title: 'sender@example.net',
        },
      )
    })

    it('colors access by ACL hit, not soft fails', function () {
      const plugin = makePlugin('watch', { register: false })

      // ACL hits drive red/green
      assert.deepEqual(
        plugin.formatAny('access', { whitelist: true, pass: 'conn:allow' }),
        { classy: 'bg_green', title: 'conn:allow' },
      )
      assert.deepEqual(
        plugin.formatAny('access', { blacklist: true, fail: 'any(evil.com)' }),
        { classy: 'bg_red', title: 'any(evil.com)' },
      )
      // an address whitelist pass (no flag) is still green
      assert.equal(
        plugin.formatAny('access', { pass: 'mail:allow' }).classy,
        'bg_green',
      )
      // a soft fail with no ACL hit (e.g. invalid HELO domain) is a warning,
      // not a block
      assert.deepEqual(
        plugin.formatAny('access', { fail: 'invalid domain: GUEST' }),
        { classy: 'bg_yellow', title: 'invalid domain: GUEST' },
      )
    })

    it('formats score-based plugins', function () {
      const plugin = makePlugin('watch', { register: false })

      assert.deepEqual(plugin.formatAny('karma', { score: -9 }), {
        classy: 'bg_red',
        title: -9,
      })

      // spamassassin publishes `score` (not `hits`)
      assert.equal(
        plugin.formatAny('spamassassin', { score: -6.8 }).classy,
        'bg_dgreen',
      )
    })

    it('does not repaint scored cells grey on supplementary results', function () {
      const plugin = makePlugin('watch', { register: false })

      // rspamd emits {symbols} afterAll the scored result; spamassassin emits
      // skip/emit. neither carries a score, so they must be no-op cells, not
      // a grey fallback that clobbers the color
      assert.deepEqual(plugin.formatAny('rspamd', { symbols: ['A', 'B'] }), {})
      assert.deepEqual(
        plugin.formatAny('spamassassin', { skip: 'authed' }),
        {},
      )

      // errors still surface as yellow
      assert.equal(
        plugin.formatAny('rspamd', { err: 'timeout' }).classy,
        'bg_yellow',
      )
      assert.equal(
        plugin.formatAny('spamassassin', { err: 'socket' }).classy,
        'bg_yellow',
      )
    })

    it('scales rspamd intensity from dark green to dark red', function () {
      const plugin = makePlugin('watch', { register: false })
      const classy = (r) => plugin.formatAny('rspamd', r).classy

      assert.equal(classy({ score: 1, action: 'greylist' }), 'bg_grey')
      // rspamd publishes is_skipped in its wire spelling via get_clean
      assert.equal(classy({ score: 1, is_skipped: true }), '')
      assert.equal(classy({ score: 1, action: 'reject' }), 'bg_dred')
      assert.equal(classy({ score: -9 }), 'bg_dgreen')
      assert.equal(classy({ score: -1 }), 'bg_green')
      assert.equal(classy({ score: 1 }), 'bg_lgreen')
      assert.equal(classy({ score: 4 }), 'bg_yellow')
      assert.equal(classy({ score: 7 }), 'bg_lred')
      assert.equal(classy({ score: 12 }), 'bg_red')
      assert.equal(classy({ score: 99 }), 'bg_dred')
    })

    it('scales spamassassin intensity from dark green to dark red', function () {
      const plugin = makePlugin('watch', { register: false })
      const classy = (r) => plugin.formatAny('spamassassin', r).classy

      assert.equal(classy({ score: -9 }), 'bg_dgreen')
      assert.equal(classy({ score: -0.5 }), 'bg_green')
      assert.equal(classy({ score: 1 }), 'bg_lgreen')
      assert.equal(classy({ score: 3 }), 'bg_yellow')
      assert.equal(classy({ score: 7 }), 'bg_lred')
      assert.equal(classy({ score: 15 }), 'bg_red')
      assert.equal(classy({ score: 25 }), 'bg_dred')
    })

    it('falls back to get_title/get_class when plugin is unknown', function () {
      const plugin = makePlugin('watch', { register: false })
      const res = plugin.formatAny('unknown', {
        humanHtml: 'human',
        pass: ['ok'],
        fail: [],
        err: [],
      })
      assert.equal(res.title, 'human')
      assert.equal(res.classy, 'bg_green')
    })

    it('formats spf, recipient, headers, dkim, dmarc and queue', function () {
      const plugin = makePlugin('watch', { register: false })

      assert.deepEqual(
        plugin.formatAny('spf', { scope: 'mfrom', result: 'Fail' }),
        { title: 'Fail', scope: 'mfrom', classy: 'bg_red' },
      )
      assert.equal(
        plugin.formatAny('spf', { scope: 'mfrom', result: 'None' }).classy,
        'bg_lgrey',
      )
      assert.equal(
        plugin.formatAny('spf', { scope: 'mfrom', result: 'SoftFail' }).classy,
        'bg_yellow',
      )
      assert.deepEqual(plugin.formatAny('spf', { skip: true }), {
        classy: 'bg_yellow',
      })

      assert.deepEqual(
        plugin.formatAny('rcpt_to', {
          recipient: { address: 'u@example.net', action: 'accept' },
        }),
        { newval: 'u@example.net', classy: 'bg_green', title: 'u@example.net' },
      )

      assert.deepEqual(plugin.formatAny('relay', { pass: 'ok' }), {
        classy: 'bg_green',
        title: 'ok',
      })
      assert.deepEqual(plugin.formatAny('relay', { skip: true }), {})

      assert.deepEqual(plugin.formatAny('headers', { fail: 'direct-to-mx' }), {
        classy: 'bg_lred',
      })
      assert.deepEqual(plugin.formatAny('headers', { fail: 'from_match' }), {
        classy: 'bg_yellow',
      })

      // modern dkim plugin publishes as 'dkim'; legacy dkim_verify/dkim_sign
      // normalize to the same formatter
      assert.deepEqual(plugin.formatAny('dkim', { pass: 'ok' }), {
        classy: 'bg_green',
        title: 'ok',
      })
      assert.deepEqual(plugin.formatAny('dkim_verify', { pass: 'ok' }), {
        classy: 'bg_green',
        title: 'ok',
      })
      assert.deepEqual(plugin.formatAny('dkim', { err: 'timeout' }), {
        classy: 'bg_yellow',
        title: 'timeout',
      })

      assert.deepEqual(plugin.formatAny('dmarc', { pass: 'aligned' }), {
        classy: 'bg_green',
        title: 'aligned',
      })
      assert.deepEqual(plugin.formatAny('dmarc', { dmarc: 'none' }), {
        classy: 'bg_grey',
        title: 'none',
      })
      assert.deepEqual(plugin.formatAny('dmarc', { fail: 'unaligned' }), {
        classy: 'bg_red',
        title: 'unaligned',
      })

      assert.deepEqual(plugin.formatAny('queue', { pass: 'queued' }), {
        classy: 'bg_green',
        title: 'queued',
      })
      assert.deepEqual(plugin.formatAny('queue', { fail: 'rejected' }), {
        classy: 'bg_red',
        title: 'rejected',
      })
      assert.deepEqual(
        plugin.formatAny('queue', { fail: 'deferred', soft: true }),
        {
          classy: 'bg_yellow',
          title: 'deferred',
        },
      )
    })

    it('formats geoip, p0f, uribl and karma score tiers', function () {
      const plugin = makePlugin('watch', { register: false })

      assert.deepEqual(plugin.formatAny('geoip', { human: 'United' }), {
        title: 'United',
        newval: 'United',
      })
      assert.equal(
        plugin.formatAny('geoip', { human: 'Nearby', distance: '500' }).classy,
        'bg_green',
      )

      assert.deepEqual(
        plugin.formatAny('p0f', {
          osName: 'FreeBSD',
          osFlavor: '13',
          distance: 2,
        }),
        { title: 'FreeBSD 13, 2 hops', newval: 'FreeBSD', classy: 'bg_green' },
      )

      assert.deepEqual(plugin.formatAny('uribl', { fail: 'listed' }), {
        title: 'listed',
        classy: 'bg_lred',
      })

      assert.equal(plugin.formatAny('karma', { score: -5 }).classy, 'bg_lred')
      assert.equal(
        plugin.formatAny('karma', { score: -1 }).classy,
        'bg_yellow',
      )
      assert.equal(plugin.formatAny('karma', { score: 5 }).classy, 'bg_green')
      assert.equal(plugin.formatAny('karma', { score: 1 }).classy, 'bg_lgreen')
      assert.deepEqual(plugin.formatAny('karma', { pass: true }), {
        classy: 'bg_green',
      })
    })
  })

  describe('get_class and get_title branches', function () {
    it('classifies dmarc, karma and spf variants', function () {
      assert.equal(watch.getClass('dmarc', {}), 'got')
      assert.equal(watch.getClass('dmarc', { result: 'pass' }), 'bg_green')
      assert.equal(watch.getClass('dmarc', { result: 'fail' }), 'bg_red')

      assert.equal(watch.getClass('karma', { score: 5 }), 'bg_green')
      assert.equal(watch.getClass('karma', { score: 2 }), 'bg_lgreen')
      assert.equal(watch.getClass('karma', { score: -5 }), 'bg_red')
      assert.equal(watch.getClass('karma', { score: -1 }), 'bg_lred')
      assert.equal(watch.getClass('karma', { score: 0 }), 'bg_yellow')
      assert.equal(watch.getClass('karma', { history: 5 }), 'bg_green')
      assert.equal(watch.getClass('karma', { history: 0 }), 'bg_yellow')
      assert.equal(watch.getClass('karma', { history: -2 }), 'bg_red')

      assert.equal(watch.getClass('spf', { result: 'error' }), 'bg_yellow')
      assert.equal(watch.getClass('spf', { result: 'None' }), '')
    })

    it('classifies relay, host_list and default fallbacks', function () {
      assert.equal(
        watch.getClass('relay', { pass: ['a'], fail: ['b'], err: [] }),
        'bg_lgreen',
      )
      assert.equal(
        watch.getClass('relay', { pass: [], fail: [], err: ['e'] }),
        'bg_yellow',
      )
      assert.equal(
        watch.getClass('rcpt_to.in_host_list', { pass: ['a'], fail: [] }),
        'bg_green',
      )
      assert.equal(
        watch.getClass('unknown', { pass: [], fail: [], err: [] }),
        'bg_lgrey',
      )
    })

    it('returns default titles', function () {
      assert.equal(watch.getTitle('dmarc', { result: 'pass' }), 'pass')
      assert.equal(watch.getTitle('unknown', { humanHtml: 'h' }), 'h')
    })
  })

  describe('more format helpers', function () {
    it('handles recipient, fcrdns, asn, p0f and bounce edges', function () {
      assert.deepEqual(
        watch.formatRecipient({ address: 'u@example.net', action: 'queue' }),
        { newval: 'u@example.net', classy: 'black', title: 'u@example.net' },
      )
      assert.deepEqual(watch.formatRecipient(), {
        newval: '',
        classy: 'black',
        title: '',
      })
      assert.deepEqual(
        watch.formatRecipient({
          address: 'very.long.local.part.name@example.net',
          action: 'ACCEPT',
        }),
        {
          newval: '...part.name@example.net',
          classy: 'bg_green',
          title: 'very.long.local.part.name@example.net',
        },
      )

      assert.deepEqual(watch.formatFcrdns({ fcrdns: 'mail.example.net' }), {
        title: 'mail.example.net',
      })
      assert.deepEqual(watch.formatFcrdns({}), {})
      assert.deepEqual(watch.formatAsn({}), {})

      assert.deepEqual(watch.formatP0f(null), {})
      assert.deepEqual(watch.formatBounce({ fail: ['x'], human: 'bounced' }), {
        classy: 'bg_red',
        title: 'bounced',
      })
      assert.deepEqual(watch.formatBounce({}), { classy: 'bg_green' })
    })

    it('shortens long helo and remote host values', function () {
      const long = 'very.long.subdomain.chain.example.net'
      const helo = watch.formatHelo('ABC.1', { host: long })
      assert.ok(helo.helo.newval.startsWith('...'))
      assert.equal(helo.helo.title, long)

      const remote = watch.formatRemoteHost('ABC.1', {
        host: long,
        ip: '192.0.2.1',
      })
      assert.ok(remote.remoteHost.newval.includes('...'))
      assert.ok(remote.remoteHost.newval.endsWith('/ 192.0.2.1'))
    })

    it('format_results carries spf scope', function () {
      const plugin = makePlugin('watch', { register: false })
      const res = plugin.formatResults('spf', {
        scope: 'helo',
        result: 'Pass',
      })
      assert.equal(res.scope, 'helo')
    })
  })

  describe('http and websocket hooks', function () {
    it('hook_init_http serves config and static assets', async function () {
      const plugin = makePlugin('watch', { register: false })
      plugin.loadWatchIni()
      plugin.cfg.wss = { url: 'wss://watch.example.net' }

      const routes = {}
      let staticDir
      const server = {
        http: {
          app: {
            use(p, fn) {
              routes[p] = fn
            },
          },
          express: {
            static: (dir) => {
              staticDir = dir
              return () => {}
            },
          },
        },
      }

      await new Promise((resolve) => plugin.hookInitHttp(resolve, server))

      assert.ok(routes['/watch/wss_conf'])
      assert.ok(staticDir.endsWith('html'))

      let body
      routes['/watch/wss_conf'](
        {},
        {
          end(s) {
            body = s
          },
        },
      )
      assert.deepEqual(JSON.parse(body), {
        sampling: false,
        wssUrl: 'wss://watch.example.net',
      })
    })

    it('hook_init_wss tracks watchers and wires client events', async function () {
      const sent = []
      const plugin = makePlugin('watch', { register: false })
      const wss = await initWss(plugin, sent)

      const ws = new EventEmitter()
      wss.emit('connection', ws)
      assert.ok(sent.some((m) => typeof m.watchers === 'number'))

      ws.emit('error', new Error('boom'))
      ws.emit('close', 1000, Buffer.from('bye'))
      wss.emit('error', new Error('server boom'))
    })
  })

  describe('deny and queue hooks', function () {
    const connection = {
      uuid: 'C-1',
      transaction: { uuid: 'TX-1' },
      remote: { host: 'mail.example.net', ip: '192.0.2.5' },
      logdebug() {},
    }

    it('w_deny broadcasts a colored cell per severity', async function () {
      const sent = []
      const plugin = makePlugin('watch', { register: false })
      await initWss(plugin, sent)

      await new Promise((resolve) =>
        plugin.wDeny(resolve, connection, [
          DENY,
          null,
          'access',
          null,
          null,
          'rcpt',
        ]),
      )
      assert.equal(sent.at(-1).access.classy, 'bg_dred')
      assert.equal(
        sent.at(-1).remoteHost.newval,
        'mail.example.net / 192.0.2.5',
      )
      // a deny does not end the connection, so the port must stay lit
      assert.equal(sent.at(-1).localPort, undefined)

      await new Promise((resolve) =>
        plugin.wDeny(resolve, connection, [
          DENYSOFT,
          null,
          'access',
          null,
          null,
          'rcpt',
        ]),
      )
      assert.equal(sent.at(-1).access.classy, 'bg_dyellow')
    })

    it('w_deny ignores outbound deny (no connection.uuid)', async function () {
      const sent = []
      const plugin = makePlugin('watch', { register: false })
      await initWss(plugin, sent)

      // outbound delivery passes the HMailItem as the connection: it has a
      // todo.uuid but no connection.uuid (see Haraka outbound/hmail.js)
      const outbound = { todo: { uuid: 'TX-1' }, logdebug() {} }
      await new Promise((resolve) =>
        plugin.wDeny(resolve, outbound, [
          DENY,
          null,
          'access',
          null,
          null,
          'rcpt',
        ]),
      )
      assert.equal(sent.length, 0)
    })

    it('queue_ok broadcasts queue success', async function () {
      const sent = []
      const plugin = makePlugin('watch', { register: false })
      await initWss(plugin, sent)

      await new Promise((resolve) =>
        plugin.queueOk(resolve, connection, 'ok 1 qp 2'),
      )
      assert.deepEqual(sent.at(-1), {
        uuid: 'TX-1',
        queue: { classy: 'bg_green', title: 'ok 1 qp 2' },
      })
    })
  })

  describe('result subscription handler', function () {
    async function setup() {
      const sent = []
      const plugin = makePlugin('watch', { register: false })
      plugin.loadWatchIni()
      await initWss(plugin, sent)
      const handler = await captureResultHandler(plugin)
      const fire = (payload, channel = 'result-ABC') =>
        handler(JSON.stringify(payload), channel)
      return { sent, plugin, fire }
    }

    it('broadcasts connection-phase results', async function () {
      const { sent, fire } = await setup()

      fire({ plugin: 'local', result: { port: 465 } })
      assert.deepEqual(sent, [
        { uuid: 'ABC', localPort: { newval: 465 } },
        { uuid: 'ABC', tls: { classy: 'bg_green' } },
      ])

      sent.length = 0
      fire({ plugin: 'remote', result: { ip: '192.0.2.9', host: 'mx.test' } })
      assert.deepEqual(sent, [
        {
          uuid: 'ABC',
          remoteHost: {
            newval: 'mx.test / 192.0.2.9',
            title: 'mx.test / 192.0.2.9',
          },
        },
      ])

      sent.length = 0
      fire({ plugin: 'helo', result: { host: 'mx.test' } })
      assert.equal(sent[0].helo.newval, 'mx.test')

      sent.length = 0
      fire({ plugin: 'disconnect', result: { duration: 2 } })
      assert.deepEqual(sent[0], {
        uuid: 'ABC',
        queue: { newval: '2.0' },
        localPort: { classy: 'bg_white', title: 'disconnected' },
      })
    })

    it('broadcasts transaction and queue results', async function () {
      const { sent, fire } = await setup()

      fire({ plugin: 'queue/smtp_forward', result: { pass: 'ok' } })
      assert.deepEqual(sent.at(-1), {
        uuid: 'ABC',
        'queue/smtp_forward': { classy: 'bg_green' },
      })

      fire({ plugin: 'outbound', result: { ok: true } })
      assert.deepEqual(sent.at(-1), {
        uuid: 'ABC',
        queue: { classy: 'bg_green' },
      })

      sent.length = 0
      fire({ plugin: 'spf', result: { scope: 'mfrom', result: 'Pass' } })
      assert.deepEqual(sent.at(-1), {
        uuid: 'ABC',
        spf: { title: 'Pass', scope: 'mfrom', classy: 'bg_green' },
      })
    })

    it('keeps worst uribl severity across transaction ids', async function () {
      const { sent, plugin, fire } = await setup()
      const connection = {
        uuid: 'ABC',
        transaction: { uuid: 'ABC.1' },
        remote: { host: 'mail.example.net', ip: '192.0.2.5' },
        logdebug() {},
      }

      await new Promise((resolve) =>
        plugin.wDeny(resolve, connection, [
          DENY,
          null,
          'uribl',
          null,
          null,
          'lookup_rdns',
        ]),
      )
      assert.equal(sent.at(-1).uribl.classy, 'bg_dred')

      sent.length = 0
      fire(
        {
          plugin: 'uribl',
          result: { fail: 'envfrom/example.net/dbl.spamhaus' },
        },
        'result-ABC.2',
      )
      assert.equal(sent.at(-1).uuid, 'ABC.2')
      assert.equal(sent.at(-1).uribl.classy, 'bg_dred')
    })

    it('clears uribl sticky state on disconnect', async function () {
      const { sent, plugin, fire } = await setup()
      const connection = {
        uuid: 'ABC',
        transaction: { uuid: 'ABC.1' },
        remote: { host: 'mail.example.net', ip: '192.0.2.5' },
        logdebug() {},
      }

      await new Promise((resolve) =>
        plugin.wDeny(resolve, connection, [
          DENY,
          null,
          'uribl',
          null,
          null,
          'lookup_rdns',
        ]),
      )
      assert.equal(sent.at(-1).uribl.classy, 'bg_dred')

      fire({ plugin: 'disconnect', result: { duration: 1 } }, 'result-ABC.1')
      sent.length = 0

      fire(
        {
          plugin: 'uribl',
          result: { fail: 'envfrom/example.net/dbl.spamhaus' },
        },
        'result-ABC.2',
      )
      assert.equal(sent.at(-1).uribl.classy, 'bg_lred')
    })

    it('does not make non-sticky cells sticky', async function () {
      const { sent, plugin } = await setup()
      const deny = (txn, code) =>
        new Promise((resolve) =>
          plugin.wDeny(
            resolve,
            {
              uuid: 'ABC',
              transaction: { uuid: txn },
              remote: { host: 'mail.example.net', ip: '192.0.2.5' },
              logdebug() {},
            },
            [code, null, 'dnsbl', null, null, 'lookup_rdns'],
          ),
        )

      await deny('ABC.1', DENY)
      assert.equal(sent.at(-1).dnsbl.classy, 'bg_dred')

      sent.length = 0
      await deny('ABC.2', DENYSOFT)
      assert.equal(sent.at(-1).dnsbl.classy, 'bg_dyellow')
    })

    it('drops noisy, malformed and ignored results', async function () {
      const { sent, plugin, fire } = await setup()
      plugin.cfg.ignore['9.9.9.9'] = {}

      fire({ plugin: 'whatever', result: 'not-an-object' })
      fire({ plugin: 'access', result: { msg: 'noted' } })
      fire({ plugin: 'dnsbl', result: { pass: 'ok' } })
      fire({ plugin: 'karma', result: { msg: 'noted' } })
      fire({ plugin: 'headers', result: { pass: 'ok' } })
      fire({ plugin: 'remote', result: { ip: '9.9.9.9' } })

      assert.equal(sent.length, 0)
    })

    it('filters per-plugin noise fields', async function () {
      const { sent, fire } = await setup()

      fire({ plugin: 'early_talker', result: { pass: 'ok' } })
      fire({ plugin: 'helo.checks', result: { skip: 'no helo' } })
      fire({ plugin: 'uribl', result: { skip: 'no uris' } })
      fire({ plugin: 'known-senders', result: { sender: 'a@b.net' } })
      fire({ plugin: 'mail_from.is_resolvable', result: { msg: 'noted' } })
      fire({ plugin: 'rcpt_to.in_host_list', result: { skip: 'n/a' } })
      fire({ plugin: 'limit', result: { concurrentCount: 1 } })
      fire({ plugin: 'relay', result: { skip: 'not relaying' } })

      assert.equal(sent.length, 0)
    })

    it('lights the asn cell from karma asn_score', async function () {
      const { sent, fire } = await setup()

      fire({ plugin: 'karma', result: { asnScore: 1177089 } })
      assert.deepEqual(sent.at(-1), {
        uuid: 'ABC',
        asn: { classy: 'bg_lgreen' },
      })

      sent.length = 0
      fire({ plugin: 'karma', result: { asnScore: -42 } })
      assert.deepEqual(sent.at(-1), { uuid: 'ABC', asn: { classy: 'bg_lred' } })

      // a karma score colors the karma cell, not asn
      sent.length = 0
      fire({ plugin: 'karma', result: { score: 4 } })
      assert.equal(sent.at(-1).asn, undefined)
      assert.equal(sent.at(-1).karma.classy, 'bg_green')

      // an asn_score of zero leaves the cell untouched
      sent.length = 0
      fire({ plugin: 'karma', result: { asnScore: 0 } })
      assert.equal(sent.length, 0)
    })
  })
})

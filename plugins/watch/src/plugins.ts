// Per-plugin display registry. Each entry describes how a published result is
// rendered as a dashboard cell:
//   drop   - result keys whose presence means "noise, don't redraw"
//   quiet  - predicate for conditional noise suppression
//   format - (result) => cell | undefined; undefined falls back to the
//            generic get_title/get_class classifier in format_result()
//
// Connection-phase results (local/remote/helo/reset/disconnect/queue) are not
// here; they update connection-level cells and are handled in index.js.

// Color ramp, hammy (dark green) to spammy (dark red). Score-based plugins use
// it so intensity tracks the score instead of collapsing into a few buckets.
function rampClass(value, bands) {
  for (const [below, cls] of bands) {
    if (value < below) return cls
  }
}

const spamassassinRamp = [
  [-5, 'bg_dgreen'],
  [0, 'bg_green'],
  [2, 'bg_lgreen'],
  [5, 'bg_yellow'],
  [10, 'bg_lred'],
  [20, 'bg_red'],
  [Infinity, 'bg_dred'],
]

const rspamdRamp = [
  [-5, 'bg_dgreen'],
  [0, 'bg_green'],
  [3, 'bg_lgreen'],
  [6, 'bg_yellow'],
  [10, 'bg_lred'],
  [15, 'bg_red'],
  [Infinity, 'bg_dred'],
]

function shorten(value) {
  if (typeof value !== 'string' || value.length <= 22) return value
  return `..${value.slice(-22)}`
}

function getPluginName(piName) {
  // coalesce auth/* and queue/* plugins to 'auth' and 'queue'
  if (/^(queue|auth)\//.test(piName)) return piName.split('/').shift()

  switch (piName) {
    case 'connect.fcrdns':
      return 'fcrdns'
    case 'connect.asn':
      return 'asn'
    case 'connect.geoip':
      return 'geoip'
    case 'connect.p0f':
      return 'p0f'
    case 'data.uribl':
      return 'uribl'
    case 'dkim_verify':
    case 'dkim_sign':
      return 'dkim'
    case 'dmarc-perl':
    case 'data.dmarc':
      return 'dmarc'
    case 'data.headers':
      return 'headers'
    case 'outbound':
      return 'queue'
  }

  return piName
}

function formatRecipient(r = {}) {
  const address = typeof r.address === 'string' ? r.address : ''
  const action = typeof r.action === 'string' ? r.action.toLowerCase() : ''
  const actionClass = {
    reject: 'bg_red',
    accept: 'bg_green',
  }

  return {
    newval: shorten(address),
    classy: actionClass[action] || 'black',
    title: address,
  }
}

function formatDefault(r) {
  if (r.pass) return { classy: 'bg_green', title: r.pass }
  if (r.fail) return { classy: 'bg_red', title: r.fail }
  if (r.err) return { classy: 'bg_yellow', title: r.err }
}

function formatFcrdns(r) {
  if (r.pass) return { classy: 'bg_green' }
  if (r.fail) return { title: r.fail, classy: 'bg_lred' }
  if (r.fcrdns) {
    if (typeof r.fcrdns === 'string') return { title: r.fcrdns }
    if (Array.isArray(r.fcrdns) && r.fcrdns.length) {
      return { title: r.fcrdns.join(' ') }
    }
  }
  return {}
}

function formatAsn(r) {
  if (r.pass) return { classy: 'bg_green' }
  if (r.fail) return { title: r.fail, classy: 'bg_lred' }
  if (r.asn) return { newval: r.asn, title: r.net }
  return {}
}

function formatP0f(r) {
  if (!r || !r.osName) return {}
  const f = {
    title: `${r.osName} ${r.osFlavor}, ${r.distance} hops`,
    newval: r.osName,
  }
  if (/freebsd|mac|ios/i.test(r.osName)) f.classy = 'bg_green'
  if (/windows/i.test(r.osName)) f.classy = 'bg_red'
  return f
}

function formatBounce(r) {
  if (!r) return {}
  if (r.isa === 'no') return { classy: 'bg_lgreen', title: 'not a bounce' }
  if (r.fail && r.fail.length) return { classy: 'bg_red', title: r.human }
  return { classy: 'bg_green' }
}

function formatHelo(uuid, r) {
  const host = r.host || ''
  return {
    uuid,
    helo: {
      newval: host.length > 22 ? `...${host.slice(-22)}` : host,
      title: r.host,
      classy: 'bg_white',
    },
  }
}

function passFailClass(r, none) {
  if (r.pass.length && r.fail.length === 0) return 'bg_green'
  if (r.pass.length) return 'bg_lgreen'
  if (r.fail.length) return 'bg_red'
  if (r.err.length) return 'bg_yellow'
  return none
}

function hostListClass(r) {
  if (r.pass.length && r.fail.length === 0) return 'bg_green'
  if (r.pass.length) return 'bg_lgreen'
  return ''
}

function karmaClass(r) {
  if (r.score === undefined) {
    const history = parseFloat(r.history) || 0
    if (history > 2) return 'bg_green'
    if (history < -1) return 'bg_red'
    return 'bg_yellow'
  }
  const score = parseFloat(r.score) || 0
  if (score > 3) return 'bg_green'
  if (score > 0) return 'bg_lgreen'
  if (score < -3) return 'bg_red'
  if (score < 0) return 'bg_lred'
  return 'bg_yellow'
}

function dmarcClass(r) {
  if (!r.result) return 'got'
  const comment = r.reason && r.reason.length ? r.reason[0].comment : ''
  if (r.result === 'pass') return 'bg_green'
  if (comment === 'no policy') return 'bg_yellow'
  return 'bg_red'
}

function spfClass(r) {
  if (r.result === 'Pass') return 'bg_green'
  if (r.result === 'Neutral') return 'bg_lgreen'
  if (/fail/i.test(r.result)) return 'bg_red'
  if (/error/i.test(r.result)) return 'bg_yellow'
  return ''
}

function getClass(piName, r) {
  if (!r.pass) r.pass = []
  if (!r.fail) r.fail = []
  if (!r.err) r.err = []

  switch (piName) {
    case 'dmarc':
    case 'dmarc-perl':
    case 'data.dmarc':
      return dmarcClass(r)
    case 'karma':
      return karmaClass(r)
    case 'relay':
      return passFailClass(r, '')
    case 'rcpt_to.in_host_list':
      return hostListClass(r)
    case 'spf':
      return spfClass(r)
    default:
      return passFailClass(r, 'bg_lgrey')
  }
}

function getTitle(piName, r) {
  // title: the value shown in the HTML tooltip
  switch (piName) {
    case 'dmarc':
    case 'dmarc-perl':
    case 'data.dmarc': {
      const comment = r.reason && r.reason.length ? r.reason[0].comment : ''
      return r.result === 'pass'
        ? r.result
        : [r.result, r.disposition, comment].join(', ')
    }
    case 'queue':
      return r.human
    default:
      return r.humanHtml
  }
}

function formatResults(piName, r) {
  const s = {
    title: getTitle(piName, r),
    classy: getClass(piName, r),
  }

  if (piName === 'spf') {
    s.scope = r.scope
  }
  return s
}

function formatRemoteHost(uuid, r) {
  const host = r.host || ''
  const ip = r.ip || ''
  const hostShort = normalizeHost(host)

  return {
    uuid,
    remoteHost: {
      newval: hostShort ? `${hostShort} / ${ip}` : ip,
      title: hostShort ? `${hostShort} / ${ip}` : ip,
    },
  }
}

function normalizeHost(host) {
  if (host === 'DNSERROR' || host === 'Unknown') return ''
  if (host.length > 22) return `...${host.substring(host.length - 20)}`
  return host
}

function getRemoteHost(connection) {
  let host = ''
  let ip = ''
  if (connection.remote) {
    if (connection.remote.host) host = connection.remote.host
    if (connection.remote.ip) ip = connection.remote.ip
  }

  const hostShort = normalizeHost(host)

  return {
    newval: hostShort ? `${hostShort} / ${ip}` : ip,
    title: hostShort ? `${hostShort} / ${ip}` : ip,
  }
}

function passFail(r) {
  if (r.pass || r.fail) return formatDefault(r)
  if (r.skip) return {}
}

function formatAccess(r) {
  // an ACL hit drives the color: whitelist allows (green), blacklist blocks
  // (red). a bare fail with no ACL hit (e.g. invalid HELO domain) is a soft
  // warning, not a block. blacklist denials also get dark red from w_deny.
  if (r.whitelist) return { classy: 'bg_green', title: r.pass }
  if (r.blacklist) return { classy: 'bg_red', title: r.fail }
  if (r.fail) return { classy: 'bg_yellow', title: r.fail }
  if (r.pass) return { classy: 'bg_green', title: r.pass }
  if (r.skip) return {}
}

function formatTls(r) {
  if (!r.enabled) return
  return {
    classy: r.verified ? 'bg_green' : 'bg_lgreen',
    title: JSON.stringify(r),
  }
}

function formatList(r) {
  if (r.fail) return { title: r.fail, classy: 'bg_lred' }
}

function formatGeoip(r) {
  const f = {}
  if (r.human) {
    f.title = r.human
    f.newval = r.human.substring(0, 6)
  }
  if (r.distance) {
    f.classy = parseInt(r.distance, 10) > 4000 ? 'bg_red' : 'bg_green'
  }
  return f
}

function formatKarma(r) {
  if (r.score !== undefined) {
    if (r.score < -8) return { classy: 'bg_red', title: r.score }
    if (r.score < -3) return { classy: 'bg_lred', title: r.score }
    if (r.score < 0) return { classy: 'bg_yellow', title: r.score }
    if (r.score > 3) return { classy: 'bg_green', title: r.score }
    if (r.score >= 0) return { classy: 'bg_lgreen', title: r.score }
  }
  if (r.fail) return { title: r.fail }
  if (r.err) return { title: r.err, classy: 'bg_yellow' }
  if (r.emit) return {}
  if (r.pass) return { classy: 'bg_green' }
}

// karma reports the remote's ASN reputation as asnScore; light the asn cell
// green/red by its sign (the karma cell itself ignores this message)
function karmaAsnCell(r) {
  const score = parseFloat(r.asnScore)
  if (!score) return null
  return { asn: { classy: score > 0 ? 'bg_lgreen' : 'bg_lred' } }
}

function formatMailFrom(r) {
  if (!r.address) return
  return { newval: shorten(r.address), classy: 'black', title: r.address }
}

function formatSpf(r) {
  if (r.scope) {
    const res = { title: r.result, scope: r.scope }
    switch (r.result) {
      case 'None':
        res.classy = 'bg_lgrey'
        break
      case 'Pass':
        res.classy = 'bg_green'
        break
      case 'Fail':
        res.classy = 'bg_red'
        break
      case 'SoftFail':
        res.classy = 'bg_yellow'
        break
    }
    return res
  }
  if (r.skip) return { classy: 'bg_yellow' }
}

function formatRecipientResult(r) {
  if (r.recipient) return formatRecipient(r.recipient)
}

function formatHeaders(r) {
  // fail labels are data published by the headers plugin (from_match(...))
  if (r.fail) {
    if (/^direct/.test(r.fail)) return { classy: 'bg_lred' }
    if (/^from_match/.test(r.fail)) return { classy: 'bg_yellow' }
  }
}

function formatDkim(r) {
  if (r.pass || r.fail) return formatDefault(r)
  if (r.err) return { classy: 'bg_yellow', title: r.err }
}

function formatRspamd(r) {
  if (r.score !== undefined) {
    let classy
    // is_skipped arrives in rspamd's wire spelling via get_clean
    if (r.is_skipped === true) classy = ''
    else if (r.action === 'greylist') classy = 'bg_grey'
    else if (r.action === 'reject') classy = 'bg_dred'
    else classy = rampClass(parseFloat(r.score), rspamdRamp)
    return { classy, title: JSON.stringify(r) }
  }
  if (r.err) return { classy: 'bg_yellow', title: r.err }
  // supplementary results (symbols, etc.) must not repaint the scored cell
  return {}
}

function formatSpamassassin(r) {
  const score = r.score ?? r.hits
  if (score !== undefined) {
    return {
      classy: rampClass(parseFloat(score), spamassassinRamp),
      title: JSON.stringify(r),
    }
  }
  if (r.err) return { classy: 'bg_yellow', title: r.err }
  // skip/emit and other supplementary results leave the cell unchanged
  return {}
}

function formatDmarc(r) {
  if (r.pass) return { classy: 'bg_green', title: r.pass }
  if (r.fail) return { classy: 'bg_red', title: r.fail }
  if (r.dmarc === 'none') return { classy: 'bg_grey', title: r.dmarc }
  if (r.dmarc === 'other') return {}
}

function formatQueue(r) {
  if (r.pass) return { classy: 'bg_green', title: r.pass }
  if (r.fail) return { classy: r.soft ? 'bg_yellow' : 'bg_red', title: r.fail }
  if (r.msg === '') return {}
}

// Keys of this registry and of every drop list are DATA matched against what
// plugins actually publish over redis pubsub: plugin runtime IDs (config IDs
// like 'early_talker', 'mail_from') and the payload keys callers pass to
// results.add (e.g. karma's asnScore, limit's concurrentCount). Never camelCase
// them to "normalize" — match the publisher.
const noiseText = ['pass', 'skip', 'ips', 'multi', 'helo_host']

const registry = {
  access: { drop: ['msg'], format: formatAccess },
  tls: { drop: ['msg'], format: formatTls },
  dnsbl: { drop: ['emit', 'pass'], format: formatList },
  'dns-list': { drop: ['emit', 'pass'], format: formatList },
  uribl: { drop: ['pass', 'skip'], format: formatList },
  early_talker: { drop: noiseText, format: passFail },
  'helo.checks': {
    drop: ['skip', 'ips', 'multi', 'helo_host'],
    format: passFail,
  },
  karma: {
    drop: ['awards', 'msg', 'todo', 'asnScore'],
    format: formatKarma,
    extra: karmaAsnCell,
  },
  'mail_from.is_resolvable': { drop: ['msg'], format: passFail },
  'known-senders': { drop: ['rcpt_ods', 'sender'], format: passFail },
  'rcpt_to.in_host_list': { drop: ['msg', 'skip'], format: passFail },
  'rcpt_to.qmail_deliverable': { drop: ['msg', 'skip'], format: passFail },
  'qmail-deliverable': { drop: ['msg', 'skip'], format: passFail },
  limit: {
    drop: [
      'concurrentCount',
      'rateRcpt',
      'rateRcptSender',
      'rateRcptNull',
      'rateConn',
      'concurrent',
      'msg',
    ],
    format: passFail,
  },
  relay: { drop: ['skip'], format: passFail },
  headers: {
    drop: ['pass', 'msg', 'skip'],
    quiet: (r) => r.fail === 'UA',
    format: formatHeaders,
  },

  auth: { format: passFail },
  avg: { format: passFail },
  clamd: { format: passFail },
  bounce: { format: formatBounce },
  fcrdns: { format: formatFcrdns },
  asn: { format: formatAsn },
  geoip: { format: formatGeoip },
  p0f: { format: formatP0f },
  mail_from: { format: formatMailFrom },
  spf: { format: formatSpf },
  recipient: { format: formatRecipientResult },
  rcpt_to: { format: formatRecipientResult },
  dkim: { format: formatDkim },
  rspamd: { format: formatRspamd },
  spamassassin: { format: formatSpamassassin },
  dmarc: { format: formatDmarc },
  queue: { format: formatQueue },
}

function shouldDrop(piName, r) {
  const entry = registry[getPluginName(piName)]
  if (!entry) return false
  if (entry.quiet && entry.quiet(r)) return true
  if (entry.drop) {
    for (const key of entry.drop) {
      if (r[key] !== undefined) return true
    }
  }
  return false
}

function formatResult(piName, r) {
  const name = getPluginName(piName)
  const entry = registry[name]
  const cell = entry?.format ? entry.format(r) : undefined
  return (
    cell ?? {
      title: getTitle(name, r),
      classy: getClass(name, r),
    }
  )
}

// cross-plugin cells a result drives in addition to its own (e.g. karma's
// asn_score lighting the asn cell). Computed independently of should_drop.
function extraCells(piName, r) {
  const entry = registry[getPluginName(piName)]
  return entry?.extra ? entry.extra(r) || {} : {}
}

export { extraCells, formatAsn, formatBounce, formatDefault, formatFcrdns, formatHelo, formatP0f, formatRecipient, formatRemoteHost, formatResult, formatResults, getClass, getPluginName, getRemoteHost, getTitle, registry, shouldDrop }

const defaultExport = { extraCells, formatAsn, formatBounce, formatDefault, formatFcrdns, formatHelo, formatP0f, formatRecipient, formatRemoteHost, formatResult, formatResults, getClass, getPluginName, getRemoteHost, getTitle, registry, shouldDrop }
export default defaultExport

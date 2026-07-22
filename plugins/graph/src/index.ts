import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)

import urlp from 'url'
import utils from '@tarakamail/core/utils'
import constants from '@tarakamail/core/constants'
// log our denys



let db
const select =
  'SELECT COUNT(*) AS hits, plugin FROM graphdata WHERE timestamp >= ? AND timestamp < ? GROUP BY plugin'
let insert
let plugins = {}
let config

const width = 800

function createTable() {
  db.exec(
    'CREATE TABLE IF NOT EXISTS graphdata (timestamp INTEGER NOT NULL, plugin TEXT NOT NULL)',
  ).exec('CREATE INDEX IF NOT EXISTS graphdata_idx ON graphdata (timestamp)')
}

function loadGraphIni() {
  const plugin = this
  config = plugin.config.get('graph.ini', () => {
    plugin.loadGraphIni()
  })
  const raw =
    config.main.ignoreRe ||
    plugin.config.get('grapher.ignore_re') ||
    'queue|graph|relay'
  const ignoreRe = new RegExp(raw)

  const nextPlugins = { accepted: 0, disconnectEarly: 0 }
  for (const p of plugin.config.get('plugins', 'list')) {
    if (!p.match(ignoreRe)) {
      nextPlugins[p] = 0
    }
  }
  plugins = nextPlugins
  return plugins
}

function register() {
  this.loadGraphIni()

  let sqlite3
  try {
    sqlite3 = require('sqlite3').verbose()
  } catch (e) {
    this.logerror(e.message)
    this.logerror(
      "unable to load sqlite3, try\n\n\t'npm install -g sqlite3'\n\n",
    )
    return
  }

  const dbName = config.main.dbFile || 'graphlog.db'
  db = new sqlite3.Database(dbName, createTable)
  insert = db.prepare('INSERT INTO graphdata VALUES (?,?)')

  this.registerHook('init_http', 'init_http')
  this.registerHook('disconnect', 'disconnect')
  this.registerHook('deny', 'deny')
  this.registerHook('queue_ok', 'queue_ok')
}

function initHttp(next, server) {
  const plugin = this

  server.http.app.use('/graph/data', plugin.handleData.bind(plugin))
  server.http.app.use('/graph/', plugin.handleRoot.bind(plugin))

  return next()
}

function disconnect(next, connection) {
  if (!connection.currentLine) {
    // disconnect without saying anything
    return this.deny(next, connection, [
      constants.DENY,
      'random disconnect',
      'disconnect_early',
    ])
  }
  next()
}

function deny(next, connection, params) {
  const plugin = this
  insert.bind([new Date().getTime(), params[2]], function (err) {
    if (err) {
      plugin.logerror(`Insert DENY failed: ${err}`)
      return next()
    }
    insert.run(function (err2) {
      if (err2) {
        plugin.logerror(`Insert failed: ${err2}`)
      }
      try {
        insert.reset()
      } catch (ignore) {}
      next()
    })
  })
}

function queueOk(next) {
  insert.bind([new Date().getTime(), 'accepted'], (err) => {
    if (err) {
      this.logerror(`Insert accepted failed: ${err}`)
      return next()
    }
    insert.run((err2) => {
      if (err2) {
        this.logerror(`Insert failed: ${err2}`)
      }
      try {
        insert.reset()
      } catch {}
      next()
    })
  })
}

function handleRoot(req, res) {
  res.writeHead(200, { 'Content-Type': 'text/html' })
  res.end(`<html>\
        <head>\
            <title>Haraka Mail Graphs</title>\
            <script src="https://cdnjs.cloudflare.com/ajax/libs/dygraph/2.2.1/dygraph.min.js" integrity="sha512-j+6RLnV/rO2AvirXbl+yU5JATIllIaxbV7FaSgrMkJLQa231kNXziVpbTe9+np8S6fLYiZt8Ou0JUFT84zuJdw==" crossorigin="anonymous" referrerpolicy="no-referrer"></script>\
          </head>\
          <body onload="onLoad();">\
          <script>\
            var interval_id;\
            function onLoad(period) {\
              if (!period) {\
                  period = document.location.hash.replace('#','') || 'day';\
              }\
              var graph = new Dygraph(\
                document.getElementById("graph"),\
                "data?period=" + period,\
                {\
                    connectSeparatedPoints: true,\
                    fillGraph: true,\
                    stackedGraph: true,\
                    legend: "always",\
                    rollPeriod: 10,\
                    showRoller: true,\
                    labelsDiv: document.getElementById("labels"),\
                    labelsKMB: true,\
                    ylabel: "Emails Per Minute",\
                    labelsSeparateLines: true,\
                }\
              );\
              if (interval_id) {\
                clearInterval(interval_id);\
                interval_id = null;\
              }\
              if (period === "hour") {\
                interval_id = setInterval(function() {\
                  graph.updateOptions( { file: "data?period=" + period } );\
                }, 10000);\
              }\
            }\
          </script>\
            <h1>Haraka Mail Graphs</h1>\
            <div style="text-indent: 100px;">\
            <a href="#year" onclick="onLoad('year');">Year</a>\
            <a href="#month" onclick="onLoad('month');">Month</a>\
            <a href="#week" onclick="onLoad('week');">Week</a>\
            <a href="#day" onclick="onLoad('day');">Day</a>\
            <a href="#hour" onclick="onLoad('hour');">Hour</a>\
            </div>\
            <hr>\
            <div id="graph" style="height: 300px; width: ${width}px;"></div>\
            <div id="labels"></div>\
          </body>\
        </html>\
    `)
}

function handleData(req, res) {
  const parsed = urlp.parse(req.url, true)
  res.writeHead(200, { 'Content-Type': 'text/plain' })
  let distance
  // this.loginfo("query period: " + (parsed.query.period || 'day'));
  switch (parsed.query.period) {
    case 'year':
      distance = 86400000 * 365
      break
    case 'month':
      distance = 86400000 * 7 * 4 // ok, so 4 weeks
      break
    case 'week':
      distance = 86400000 * 7
      break
    case 'hour':
      distance = 3600000
      break
    // case 'day':
    default:
      distance = 86400000
  }

  const today = new Date().getTime()
  const earliest = today - distance
  const groupBy = distance / width // one data point per pixel

  res.write(`Date,${utils.sortKeys(plugins).join(',')}\n`)

  this.getData(res, earliest, today, groupBy)
}

function getData(res, earliest, today, groupBy) {
  const nextStop = earliest + groupBy
  const aggregate = resetAgg()
  const plugin = this

  function writeTo(data) {
    // plugin.loginfo(data);
    res.write(`${data}\n`)
  }

  db.each(
    select,
    [earliest, nextStop],
    function (err, row) {
      if (err) {
        res.end()
        return plugin.logerror(`SELECT failed: ${err}`)
      }
      plugin.loginfo(`got: ${row.hits}, ${row.plugin} next_stop: ${nextStop}`)

      aggregate[row.plugin] = row.hits
    },
    function () {
      writeTo(
        `${utils.ISODate(new Date(nextStop))},${utils
          .sortKeys(plugins)
          .map(function (i) {
            return 1000 * 60 * (aggregate[i] / groupBy)
          })
          .join(',')}`,
      )
      if (nextStop >= today) {
        return res.end()
      } else {
        return process.nextTick(function () {
          plugin.getData(res, nextStop, today, groupBy)
        })
      }
    },
  )
}

function resetAgg() {
  const agg = {}
  for (const p in plugins) {
    agg[p] = 0
  }
  return agg
}

export { deny, disconnect, getData, handleData, handleRoot, initHttp, loadGraphIni, queueOk, register }

const plugin = { deny, disconnect, getData, handleData, handleRoot, initHttp, loadGraphIni, queueOk, register }
export default plugin

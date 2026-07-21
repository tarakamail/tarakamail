'use strict'

module.exports = (context = {}) => ({
  main: {
    host: context.host || 'js-ini-fallback-host',
  },
})

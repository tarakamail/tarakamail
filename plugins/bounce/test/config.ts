import { describe, it, beforeEach } from 'vitest'

import { makePlugin } from '@tarakamail/test-fixtures'

import assert from 'node:assert/strict'
import crypto from 'node:crypto'


let plugin

beforeEach(() => {
  plugin = makePlugin('bounce')
})

describe('register', () => {
  it('loads all configs', () => {
    delete plugin.cfg

    plugin.register()

    assert.ok(plugin.cfg.check) // load_bounce_ini
    assert.ok(plugin.cfg.reject)
    assert.ok(plugin.cfg.validation)
    assert.ok(plugin.cfg.invalidAddrs) // load_bounce_bad_rcpt
    assert.ok(plugin.cfg.whitelist) // load_bounce_whitelist
  })

  it('registers hooks', () => {
    assert.deepEqual(plugin.hooks, {
      mail: ['check_null_sender', 'reject_all'],
      rcpt_ok: ['bad_rcpt'],
      data: ['single_recipient', 'bounce_spf_enable'],
      data_post: ['empty_return_path', 'create_validation_hash', 'validate_bounce', 'bounce_spf'],
    })
  })
})

describe('load_configs', () => {
  it('load_bounce_ini', () => {
    plugin.loadBounceIni()

    assert.ok(plugin.cfg.check)
    assert.ok(plugin.cfg.reject)
    // validate_config ran and applied its defaults
    assert.equal(plugin.cfg.validation.hashAlgorithm, 'sha256')
    assert.equal(plugin.cfg.validation.maxHashAgeDays, 6)
  })

  it('load_bounce_bad_rcpt', () => {
    plugin.loadBounceBadRcpt()

    assert.ok(Array.isArray(plugin.cfg.invalidAddrs))
  })

  it('load_bounce_whitelist', () => {
    plugin.loadBounceWhitelist()

    assert.ok(plugin.cfg.whitelist)
  })
})

describe('validate_config', () => {
  beforeEach(() => {
    plugin.cfg = {
      validation: {
        maxHashAgeDays: 6,
        hashAlgorithm: 'sha256',
        secret: crypto.randomBytes(32).toString('base64'),
      },
      check: {
        singleRecipient: true,
        emptyReturnPath: false,
        bounceSpf: true,
        hashValidation: false,
        hashDate: true,
      },
      reject: {
        singleRecipient: true,
        emptyReturnPath: false,
        bounceSpf: false,
        hashValidation: false,
        hashDate: false,
      },
    }
  })

  it('will enable single recipient check', () => {
    plugin.cfg.check.singleRecipient = false

    plugin.validateConfig()

    assert.ok(plugin.cfg.check.singleRecipient)
  })

  it('will enable empty return path check', () => {
    plugin.cfg.reject.emptyReturnPath = true

    plugin.validateConfig()

    assert.ok(plugin.cfg.check.emptyReturnPath)
  })

  it('will enable bounce SPF check', () => {
    plugin.cfg.check.bounceSpf = false
    plugin.cfg.reject.bounceSpf = true

    plugin.validateConfig()

    assert.ok(plugin.cfg.check.bounceSpf)
  })

  it('will enable hash date check', () => {
    plugin.cfg.check.hashValidation = true
    plugin.cfg.check.hashDate = false
    plugin.cfg.reject.hashDate = true

    plugin.validateConfig()

    assert.ok(plugin.cfg.check.hashDate)
  })

  it('will not check hash validation', () => {
    plugin.validateConfig()

    assert.equal(plugin.cfg.check.hashValidation, false)
  })

  it('has invalid hash algorithm', () => {
    plugin.cfg.check.hashValidation = true
    plugin.cfg.validation.hashAlgorithm = 'invalid_algorithm'

    plugin.validateConfig()

    assert.equal(plugin.cfg.check.hashValidation, false)
  })

  it('is missing the secret key', () => {
    delete plugin.cfg.validation.secret
    plugin.cfg.check.hashValidation = true

    plugin.validateConfig()

    assert.equal(plugin.cfg.check.hashValidation, false)
  })

  it('has short secret key', () => {
    plugin.cfg.validation.secret = 'short_key'
    plugin.cfg.check.hashValidation = true

    plugin.validateConfig()

    assert.equal(plugin.cfg.check.hashValidation, false)
  })

  it('has default config settings', () => {
    plugin.cfg.check.hashValidation = true
    plugin.cfg.validation.secret = 'your_generated_secret_here'

    plugin.validateConfig()

    assert.equal(plugin.cfg.check.hashValidation, false)
  })

  it('has valid config settings', () => {
    plugin.cfg.check.hashValidation = true
    plugin.cfg.validation.secret = 'valid_secret_thats_at_least_32_characters_long'

    plugin.validateConfig()

    assert.equal(plugin.cfg.check.hashValidation, true)
  })
})

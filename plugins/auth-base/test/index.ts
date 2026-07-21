import { cont as CONT, delay as DELAY, deny as DENY, denydisconnect as DENYDISCONNECT, denysoft as DENYSOFT, denysoftdisconnect as DENYSOFTDISCONNECT, disconnect as DISCONNECT, ok as OK } from '@tarakamail/constants'
import assert from 'node:assert'
import utils from '@tarakamail/utils'
import { describe, it, beforeEach } from 'vitest'
import { Address } from '@tarakamail/email-address'
import { makeConnection, makePlugin } from '@tarakamail/test-fixtures'

const state = {}
'use strict'


const _set_up = () => {
    state.plugin = makePlugin('auth/auth_base', { register: false })

    state.plugin.get_plain_passwd = (user, cb) => {
        if (user === 'test') return cb('testpass')
        return cb(null)
    }

    state.connection = makeConnection()
    state.connection.capabilities = null
}

const _set_up_2 = () => {
    state.plugin = makePlugin('auth/auth_base', { register: false })

    state.plugin.get_plain_passwd = (user, connection, cb) => {
        connection.notes.auth_custom_note = 'custom_note'
        if (user === 'test') return cb('testpass')
        return cb(null)
    }

    state.connection = makeConnection()
    state.connection.capabilities = null
}

const _set_up_custom_pwcb_opts = () => {
    state.plugin = makePlugin('auth/auth_base', { register: false })

    state.plugin.check_plain_passwd = (connection, user, passwd, pwok_cb) => {
        switch (user) {
            case 'legacyok_nomessage':
                return pwok_cb(true)
            case 'legacyfail_nomessage':
                return pwok_cb(false)
            case 'legacyok_message':
                return pwok_cb(true, 'GREAT SUCCESS')
            case 'legacyfail_message':
                return pwok_cb(false, 'FAIL 123')
            case 'newok':
                return pwok_cb(true, { message: 'KOKOKO', code: 215 })
            case 'newfail':
                return pwok_cb(false, { message: 'OHOHOH', code: 555 })
            default:
                throw 'what?!'
        }
    }

    state.connection = makeConnection()
    state.connection.capabilities = null
    state.connection.notes.resp_strings = []
    state.connection.respond = (code, msg, cb) => {
        state.connection.notes.resp_strings.push([code, msg])
        return cb()
    }
}

describe('auth_base', () => {
    describe('hook_capabilities', () => {
        beforeEach(_set_up)

        it('no TLS, no auth', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            state.plugin.hook_capabilities((rc, msg) => {
                assert.equal(undefined, rc)
                assert.equal(undefined, msg)
                assert.equal(null, state.connection.capabilities)
                done()
            }, state.connection)

}))

        it('with TLS, auth is offered', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            state.connection.tls.enabled = true
            state.connection.capabilities = []
            state.plugin.hook_capabilities((rc, msg) => {
                assert.equal(undefined, rc)
                assert.equal(undefined, msg)
                assert.ok(state.connection.capabilities.length)
                assert.ok(state.connection.capabilities[0] === 'AUTH PLAIN LOGIN CRAM-MD5')
                // console.log(state.connection.capabilities);
                done()
            }, state.connection)

}))
    })

    describe('get_plain_passwd', () => {
        beforeEach(_set_up)

        it('get_plain_passwd, no result', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            state.plugin.get_plain_passwd('user', (pass) => {
                assert.equal(pass, null)
                done()
            })

}))
        it('get_plain_passwd, test user', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            state.plugin.get_plain_passwd('test', (pass) => {
                assert.equal(pass, 'testpass')
                done()
            })

}))
    })

    describe('check_plain_passwd', () => {
        beforeEach(_set_up)

        it('valid password', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            state.plugin.check_plain_passwd(state.connection, 'test', 'testpass', (pass) => {
                assert.equal(pass, true)
                done()
            })

}))

        it('wrong password', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            state.plugin.check_plain_passwd(state.connection, 'test', 'test1pass', (pass) => {
                assert.equal(pass, false)
                done()
            })

}))

        it('null password', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            state.plugin.check_plain_passwd(state.connection, 'test', null, (pass) => {
                assert.equal(pass, false)
                done()
            })

}))
    })

    describe('select_auth_method', () => {
        beforeEach(_set_up)

        it('no auth methods yield no result', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            state.plugin.select_auth_method(
                (code) => {
                    assert.equal(code, null)
                    assert.equal(false, state.connection.relaying)
                    done()
                },
                state.connection,
                'AUTH PLAIN',
            )

}))

        it('invalid AUTH method, no result', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            state.connection.notes.allowed_auth_methods = ['PLAIN', 'LOGIN', 'CRAM-MD5']
            state.plugin.select_auth_method(
                (code) => {
                    assert.equal(code, null)
                    assert.equal(false, state.connection.relaying)
                    done()
                },
                state.connection,
                'AUTH FOO',
            )

}))

        it('valid AUTH method, valid attempt', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            const method = `PLAIN ${utils.base64('discard\0test\0testpass')}`
            state.connection.notes.allowed_auth_methods = ['PLAIN', 'LOGIN']
            state.plugin.select_auth_method(
                (code) => {
                    assert.equal(code, OK)
                    assert.ok(state.connection.relaying)
                    done()
                },
                state.connection,
                method,
            )

}))
    })

    describe('auth_plain', () => {
        beforeEach(_set_up)

        it('params type=string returns OK', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            state.plugin.auth_plain(
                (rc) => {
                    assert.equal(rc, OK)
                    assert.equal(false, state.connection.relaying)
                    done()
                },
                state.connection,
                'AUTH FOO',
            )

}))

        it('params type=empty array, returns OK', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            state.plugin.auth_plain(
                (rc) => {
                    assert.equal(rc, OK)
                    assert.equal(false, state.connection.relaying)
                    done()
                },
                state.connection,
                [],
            )

}))

        it('params type=array, successful auth', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            const method = utils.base64('discard\0test\0testpass')
            state.plugin.auth_plain(
                (rc) => {
                    assert.equal(rc, OK)
                    assert.ok(state.connection.relaying)
                    done()
                },
                state.connection,
                [method],
            )

}))

        it('params type=with two line login', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            state.plugin.auth_plain(
                (rc) => {
                    assert.equal(state.connection.notes.auth_plain_asked_login, true)
                    assert.equal(rc, OK)
                    done()
                },
                state.connection,
                '',
            )

}))
    })

    describe('check_user', () => {
        beforeEach(_set_up_2)

        it('bad auth', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            const credentials = ['matt', 'ttam']
            state.plugin.check_user(
                (code) => {
                    assert.equal(code, OK)
                    assert.equal(state.connection.relaying, false)
                    assert.equal(state.connection.notes.auth_custom_note, 'custom_note')
                    done()
                },
                state.connection,
                credentials,
                'PLAIN',
            )

}))

        it('good auth', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            const credentials = ['test', 'testpass']
            state.plugin.check_user(
                (code) => {
                    assert.equal(code, OK)
                    assert.ok(state.connection.relaying)
                    assert.equal(state.connection.notes.auth_custom_note, 'custom_note')
                    done()
                },
                state.connection,
                credentials,
                'PLAIN',
            )

}))
    })

    describe('check_user_custom_opts', () => {
        beforeEach(_set_up_custom_pwcb_opts)

        it('legacyok_nomessage', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            state.plugin.check_user(
                (code) => {
                    assert.equal(code, OK)
                    assert.equal(state.connection.relaying, true)
                    assert.deepEqual(state.connection.notes.resp_strings, [[235, '2.7.0 Authentication successful']])
                    done()
                },
                state.connection,
                ['legacyok_nomessage', 'any'],
                'PLAIN',
            )

}))

        it('legacyfail_nomessage', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            state.plugin.check_user(
                (code) => {
                    assert.equal(code, OK)
                    assert.equal(state.connection.relaying, false)
                    assert.deepEqual(state.connection.notes.resp_strings, [[535, '5.7.8 Authentication failed']])
                    done()
                },
                state.connection,
                ['legacyfail_nomessage', 'any'],
                'PLAIN',
            )

}))

        it('legacyok_message', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            state.plugin.check_user(
                (code) => {
                    assert.equal(code, OK)
                    assert.equal(state.connection.relaying, true)
                    assert.deepEqual(state.connection.notes.resp_strings, [[235, 'GREAT SUCCESS']])
                    done()
                },
                state.connection,
                ['legacyok_message', 'any'],
                'PLAIN',
            )

}))

        it('legacyfail_message', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            state.plugin.check_user(
                (code) => {
                    assert.equal(code, OK)
                    assert.equal(state.connection.relaying, false)
                    assert.deepEqual(state.connection.notes.resp_strings, [[535, 'FAIL 123']])
                    done()
                },
                state.connection,
                ['legacyfail_message', 'any'],
                'PLAIN',
            )

}))

        it('newok', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            state.plugin.check_user(
                (code) => {
                    assert.equal(code, OK)
                    assert.equal(state.connection.relaying, true)
                    assert.deepEqual(state.connection.notes.resp_strings, [[215, 'KOKOKO']])
                    done()
                },
                state.connection,
                ['newok', 'any'],
                'PLAIN',
            )

}))

        it('newfail', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            state.plugin.check_user(
                (code) => {
                    assert.equal(code, OK)
                    assert.equal(state.connection.relaying, false)
                    assert.deepEqual(state.connection.notes.resp_strings, [[555, 'OHOHOH']])
                    done()
                },
                state.connection,
                ['newfail', 'any'],
                'PLAIN',
            )

}))
    })

    describe('auth_notes_are_set', () => {
        beforeEach(_set_up_2)

        it('bad auth: no notes should be set', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            const credentials = ['matt', 'ttam']
            state.plugin.check_user(
                () => {
                    assert.equal(state.connection.notes.auth_user, undefined)
                    assert.equal(state.connection.notes.auth_passwd, undefined)
                    done()
                },
                state.connection,
                credentials,
                'PLAIN',
            )

}))

        it('good auth: dont store password', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            const creds = ['test', 'testpass']
            state.plugin.blankout_password = true
            state.plugin.check_user(
                () => {
                    assert.equal(state.connection.notes.auth_user, creds[0])
                    assert.equal(state.connection.notes.auth_passwd, undefined)
                    done()
                },
                state.connection,
                creds,
                'PLAIN',
            )

}))

        it('good auth: store password (default)', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            const creds = ['test', 'testpass']
            state.plugin.check_user(
                () => {
                    assert.equal(state.connection.notes.auth_user, creds[0])
                    assert.equal(state.connection.notes.auth_passwd, creds[1])
                    done()
                },
                state.connection,
                creds,
                'PLAIN',
            )

}))
    })

    describe('hook_unrecognized_command', () => {
        beforeEach(_set_up)

        it('AUTH type FOO', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            const params = ['AUTH', 'FOO']
            state.connection.notes.allowed_auth_methods = ['PLAIN', 'LOGIN']
            state.plugin.hook_unrecognized_command(
                (code) => {
                    assert.equal(code, null)
                    assert.equal(state.connection.relaying, false)
                    done()
                },
                state.connection,
                params,
            )

}))

        it('AUTH PLAIN', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            const params = ['AUTH', 'PLAIN', utils.base64('discard\0test\0testpass')]
            state.connection.notes.allowed_auth_methods = ['PLAIN', 'LOGIN']
            state.plugin.hook_unrecognized_command(
                (code) => {
                    assert.equal(code, OK)
                    assert.ok(state.connection.relaying)
                    done()
                },
                state.connection,
                params,
            )

}))

        it('AUTH PLAIN, authenticating', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            state.connection.notes.allowed_auth_methods = ['PLAIN', 'LOGIN']
            state.connection.notes.authenticating = true
            state.connection.notes.auth_method = 'PLAIN'
            state.plugin.hook_unrecognized_command(
                (code) => {
                    assert.equal(code, OK)
                    assert.ok(state.connection.relaying)
                    done()
                },
                state.connection,
                [utils.base64('discard\0test\0testpass')],
            )

}))
    })

    describe('auth_login', () => {
        beforeEach(_set_up)

        it('AUTH LOGIN', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            const params = ['AUTH', 'LOGIN']
            state.connection.notes.allowed_auth_methods = ['PLAIN', 'LOGIN']
            state.plugin.hook_unrecognized_command(
                (code) => {
                    assert.equal(code, OK)
                    assert.equal(state.connection.relaying, false)
                    assert.equal(state.connection.notes.auth_login_asked_login, true)

                    state.plugin.hook_unrecognized_command(
                        (code) => {
                            assert.equal(code, OK)
                            assert.equal(state.connection.notes.auth_login_userlogin, 'test')
                            assert.equal(state.connection.relaying, false)
                            state.plugin.hook_unrecognized_command(
                                (code) => {
                                    assert.equal(code, OK)
                                    assert.equal(state.connection.relaying, true)
                                    done()
                                },
                                state.connection,
                                [utils.base64('testpass')],
                            )
                        },
                        state.connection,
                        [utils.base64('test')],
                    )
                },
                state.connection,
                params,
            )

}))

        it('AUTH LOGIN <username>', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            const params = ['AUTH', 'LOGIN', utils.base64('test')]
            state.connection.notes.allowed_auth_methods = ['PLAIN', 'LOGIN']
            state.plugin.hook_unrecognized_command(
                (code) => {
                    assert.equal(code, OK)
                    assert.equal(state.connection.relaying, false)
                    assert.equal(state.connection.notes.auth_login_userlogin, 'test')
                    assert.equal(state.connection.notes.auth_login_asked_login, true)

                    state.plugin.hook_unrecognized_command(
                        (code2) => {
                            assert.equal(code2, OK)
                            assert.equal(state.connection.relaying, true)
                            done()
                        },
                        state.connection,
                        [utils.base64('testpass')],
                    )
                },
                state.connection,
                params,
            )

}))

        it('AUTH LOGIN <username>, bad protocol', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            const params = ['AUTH', 'LOGIN', utils.base64('test')]
            state.connection.notes.allowed_auth_methods = ['PLAIN', 'LOGIN']
            state.plugin.hook_unrecognized_command(
                (code) => {
                    assert.equal(code, OK)
                    assert.equal(state.connection.relaying, false)
                    assert.equal(state.connection.notes.auth_login_userlogin, 'test')
                    assert.equal(state.connection.notes.auth_login_asked_login, true)

                    state.plugin.hook_unrecognized_command(
                        (code, msg) => {
                            assert.equal(code, DENYDISCONNECT)
                            assert.equal(msg, 'bad protocol')
                            assert.equal(state.connection.relaying, false)
                            done()
                        },
                        state.connection,
                        ['AUTH', 'LOGIN'],
                    )
                },
                state.connection,
                params,
            )

}))

        it('AUTH LOGIN, reauthentication', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            const params = ['AUTH', 'LOGIN', utils.base64('test')]
            state.connection.notes.allowed_auth_methods = ['PLAIN', 'LOGIN']
            state.plugin.hook_unrecognized_command(
                (code) => {
                    assert.equal(code, OK)
                    assert.equal(state.connection.relaying, false)
                    assert.equal(state.connection.notes.auth_login_userlogin, 'test')
                    assert.equal(state.connection.notes.auth_login_asked_login, true)

                    state.plugin.hook_unrecognized_command(
                        (code) => {
                            assert.equal(code, OK)
                            assert.equal(state.connection.relaying, true)
                            assert.equal(state.connection.notes.auth_login_userlogin, null)
                            assert.equal(state.connection.notes.auth_login_asked_login, false)

                            state.plugin.hook_unrecognized_command(
                                (code) => {
                                    assert.equal(code, OK)
                                    done()
                                },
                                state.connection,
                                ['AUTH', 'LOGIN'],
                            )
                        },
                        state.connection,
                        [utils.base64('testpass')],
                    )
                },
                state.connection,
                params,
            )

}))
    })

    describe('hexi', () => {
        beforeEach(_set_up)

        it('hexi', () => {
            assert.equal(state.plugin.hexi(512), 200)
            assert.equal(state.plugin.hexi(8), 8)
        })
    })

    describe('constrain_sender', () => {
        beforeEach(_set_up)

        it('constrain_sender, domain match', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            state.mfrom = new Address('user@example.com')
            state.connection.results.add({ name: 'auth' }, { user: 'user@example.com' })
            state.plugin.constrain_sender(
                (resCode) => {
                    assert.equal(resCode, undefined)
                    done()
                },
                state.connection,
                [state.mfrom],
            )

}))

        it('constrain_sender, domain mismatch', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            state.mfrom = new Address('user@example.net')
            state.connection.results.add({ name: 'auth' }, { user: 'user@example.com' })
            state.plugin.constrain_sender(
                (resCode, denyMsg) => {
                    assert.equal(resCode, DENY)
                    assert.ok(denyMsg)
                    done()
                },
                state.connection,
                [state.mfrom],
            )

}))
        it('constrain_sender, no domain', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            state.mfrom = new Address('user@example.com')
            state.connection.results.add({ name: 'auth' }, { user: 'user' })
            state.plugin.constrain_sender(
                (resCode) => {
                    assert.equal(resCode, undefined)
                    done()
                },
                state.connection,
                [state.mfrom],
            )

}))
    })
})

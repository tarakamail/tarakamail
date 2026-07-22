import { cont as CONT, delay as DELAY, deny as DENY, denydisconnect as DENYDISCONNECT, denysoft as DENYSOFT, denysoftdisconnect as DENYSOFTDISCONNECT, disconnect as DISCONNECT, ok as OK } from '@tarakamail/core/constants'
import assert from 'node:assert'
import utils from '@tarakamail/core/utils'
import { describe, it, beforeEach } from 'vitest'
import { Address } from '@tarakamail/core/address'
import { makeConnection, makePlugin } from '@tarakamail/test-fixtures'

const state = {}
'use strict'


const _setUp = () => {
    state.plugin = makePlugin('auth/auth_base', { register: false })

    state.plugin.getPlainPasswd = (user, cb) => {
        if (user === 'test') return cb('testpass')
        return cb(null)
    }

    state.connection = makeConnection()
    state.connection.capabilities = null
}

const _setUp2 = () => {
    state.plugin = makePlugin('auth/auth_base', { register: false })

    state.plugin.getPlainPasswd = (user, connection, cb) => {
        connection.notes.authCustomNote = 'custom_note'
        if (user === 'test') return cb('testpass')
        return cb(null)
    }

    state.connection = makeConnection()
    state.connection.capabilities = null
}

const _setUpCustomPwcbOpts = () => {
    state.plugin = makePlugin('auth/auth_base', { register: false })

    state.plugin.checkPlainPasswd = (connection, user, passwd, pwokCb) => {
        switch (user) {
            case 'legacyok_nomessage':
                return pwokCb(true)
            case 'legacyfail_nomessage':
                return pwokCb(false)
            case 'legacyok_message':
                return pwokCb(true, 'GREAT SUCCESS')
            case 'legacyfail_message':
                return pwokCb(false, 'FAIL 123')
            case 'newok':
                return pwokCb(true, { message: 'KOKOKO', code: 215 })
            case 'newfail':
                return pwokCb(false, { message: 'OHOHOH', code: 555 })
            default:
                throw 'what?!'
        }
    }

    state.connection = makeConnection()
    state.connection.capabilities = null
    state.connection.notes.respStrings = []
    state.connection.respond = (code, msg, cb) => {
        state.connection.notes.respStrings.push([code, msg])
        return cb()
    }
}

describe('auth_base', () => {
    describe('hook_capabilities', () => {
        beforeEach(_setUp)

        it('no TLS, no auth', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            state.plugin.hookCapabilities((rc, msg) => {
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
            state.plugin.hookCapabilities((rc, msg) => {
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
        beforeEach(_setUp)

        it('get_plain_passwd, no result', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            state.plugin.getPlainPasswd('user', (pass) => {
                assert.equal(pass, null)
                done()
            })

}))
        it('get_plain_passwd, test user', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            state.plugin.getPlainPasswd('test', (pass) => {
                assert.equal(pass, 'testpass')
                done()
            })

}))
    })

    describe('check_plain_passwd', () => {
        beforeEach(_setUp)

        it('valid password', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            state.plugin.checkPlainPasswd(state.connection, 'test', 'testpass', (pass) => {
                assert.equal(pass, true)
                done()
            })

}))

        it('wrong password', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            state.plugin.checkPlainPasswd(state.connection, 'test', 'test1pass', (pass) => {
                assert.equal(pass, false)
                done()
            })

}))

        it('null password', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            state.plugin.checkPlainPasswd(state.connection, 'test', null, (pass) => {
                assert.equal(pass, false)
                done()
            })

}))
    })

    describe('select_auth_method', () => {
        beforeEach(_setUp)

        it('no auth methods yield no result', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            state.plugin.selectAuthMethod(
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
            state.connection.notes.allowedAuthMethods = ['PLAIN', 'LOGIN', 'CRAM-MD5']
            state.plugin.selectAuthMethod(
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
            state.connection.notes.allowedAuthMethods = ['PLAIN', 'LOGIN']
            state.plugin.selectAuthMethod(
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
        beforeEach(_setUp)

        it('params type=string returns OK', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            state.plugin.authPlain(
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
            state.plugin.authPlain(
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
            state.plugin.authPlain(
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
            state.plugin.authPlain(
                (rc) => {
                    assert.equal(state.connection.notes.authPlainAskedLogin, true)
                    assert.equal(rc, OK)
                    done()
                },
                state.connection,
                '',
            )

}))
    })

    describe('check_user', () => {
        beforeEach(_setUp2)

        it('bad auth', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            const credentials = ['matt', 'ttam']
            state.plugin.checkUser(
                (code) => {
                    assert.equal(code, OK)
                    assert.equal(state.connection.relaying, false)
                    assert.equal(state.connection.notes.authCustomNote, 'custom_note')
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
            state.plugin.checkUser(
                (code) => {
                    assert.equal(code, OK)
                    assert.ok(state.connection.relaying)
                    assert.equal(state.connection.notes.authCustomNote, 'custom_note')
                    done()
                },
                state.connection,
                credentials,
                'PLAIN',
            )

}))
    })

    describe('check_user_custom_opts', () => {
        beforeEach(_setUpCustomPwcbOpts)

        it('legacyok_nomessage', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            state.plugin.checkUser(
                (code) => {
                    assert.equal(code, OK)
                    assert.equal(state.connection.relaying, true)
                    assert.deepEqual(state.connection.notes.respStrings, [[235, '2.7.0 Authentication successful']])
                    done()
                },
                state.connection,
                ['legacyok_nomessage', 'any'],
                'PLAIN',
            )

}))

        it('legacyfail_nomessage', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            state.plugin.checkUser(
                (code) => {
                    assert.equal(code, OK)
                    assert.equal(state.connection.relaying, false)
                    assert.deepEqual(state.connection.notes.respStrings, [[535, '5.7.8 Authentication failed']])
                    done()
                },
                state.connection,
                ['legacyfail_nomessage', 'any'],
                'PLAIN',
            )

}))

        it('legacyok_message', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            state.plugin.checkUser(
                (code) => {
                    assert.equal(code, OK)
                    assert.equal(state.connection.relaying, true)
                    assert.deepEqual(state.connection.notes.respStrings, [[235, 'GREAT SUCCESS']])
                    done()
                },
                state.connection,
                ['legacyok_message', 'any'],
                'PLAIN',
            )

}))

        it('legacyfail_message', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            state.plugin.checkUser(
                (code) => {
                    assert.equal(code, OK)
                    assert.equal(state.connection.relaying, false)
                    assert.deepEqual(state.connection.notes.respStrings, [[535, 'FAIL 123']])
                    done()
                },
                state.connection,
                ['legacyfail_message', 'any'],
                'PLAIN',
            )

}))

        it('newok', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            state.plugin.checkUser(
                (code) => {
                    assert.equal(code, OK)
                    assert.equal(state.connection.relaying, true)
                    assert.deepEqual(state.connection.notes.respStrings, [[215, 'KOKOKO']])
                    done()
                },
                state.connection,
                ['newok', 'any'],
                'PLAIN',
            )

}))

        it('newfail', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            state.plugin.checkUser(
                (code) => {
                    assert.equal(code, OK)
                    assert.equal(state.connection.relaying, false)
                    assert.deepEqual(state.connection.notes.respStrings, [[555, 'OHOHOH']])
                    done()
                },
                state.connection,
                ['newfail', 'any'],
                'PLAIN',
            )

}))
    })

    describe('auth_notes_are_set', () => {
        beforeEach(_setUp2)

        it('bad auth: no notes should be set', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            const credentials = ['matt', 'ttam']
            state.plugin.checkUser(
                () => {
                    assert.equal(state.connection.notes.authUser, undefined)
                    assert.equal(state.connection.notes.authPasswd, undefined)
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
            state.plugin.blankoutPassword = true
            state.plugin.checkUser(
                () => {
                    assert.equal(state.connection.notes.authUser, creds[0])
                    assert.equal(state.connection.notes.authPasswd, undefined)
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
            state.plugin.checkUser(
                () => {
                    assert.equal(state.connection.notes.authUser, creds[0])
                    assert.equal(state.connection.notes.authPasswd, creds[1])
                    done()
                },
                state.connection,
                creds,
                'PLAIN',
            )

}))
    })

    describe('hook_unrecognized_command', () => {
        beforeEach(_setUp)

        it('AUTH type FOO', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            const params = ['AUTH', 'FOO']
            state.connection.notes.allowedAuthMethods = ['PLAIN', 'LOGIN']
            state.plugin.hookUnrecognizedCommand(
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
            state.connection.notes.allowedAuthMethods = ['PLAIN', 'LOGIN']
            state.plugin.hookUnrecognizedCommand(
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
            state.connection.notes.allowedAuthMethods = ['PLAIN', 'LOGIN']
            state.connection.notes.authenticating = true
            state.connection.notes.authMethod = 'PLAIN'
            state.plugin.hookUnrecognizedCommand(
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
        beforeEach(_setUp)

        it('AUTH LOGIN', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            const params = ['AUTH', 'LOGIN']
            state.connection.notes.allowedAuthMethods = ['PLAIN', 'LOGIN']
            state.plugin.hookUnrecognizedCommand(
                (code) => {
                    assert.equal(code, OK)
                    assert.equal(state.connection.relaying, false)
                    assert.equal(state.connection.notes.authLoginAskedLogin, true)

                    state.plugin.hookUnrecognizedCommand(
                        (code) => {
                            assert.equal(code, OK)
                            assert.equal(state.connection.notes.authLoginUserlogin, 'test')
                            assert.equal(state.connection.relaying, false)
                            state.plugin.hookUnrecognizedCommand(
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
            state.connection.notes.allowedAuthMethods = ['PLAIN', 'LOGIN']
            state.plugin.hookUnrecognizedCommand(
                (code) => {
                    assert.equal(code, OK)
                    assert.equal(state.connection.relaying, false)
                    assert.equal(state.connection.notes.authLoginUserlogin, 'test')
                    assert.equal(state.connection.notes.authLoginAskedLogin, true)

                    state.plugin.hookUnrecognizedCommand(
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
            state.connection.notes.allowedAuthMethods = ['PLAIN', 'LOGIN']
            state.plugin.hookUnrecognizedCommand(
                (code) => {
                    assert.equal(code, OK)
                    assert.equal(state.connection.relaying, false)
                    assert.equal(state.connection.notes.authLoginUserlogin, 'test')
                    assert.equal(state.connection.notes.authLoginAskedLogin, true)

                    state.plugin.hookUnrecognizedCommand(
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
            state.connection.notes.allowedAuthMethods = ['PLAIN', 'LOGIN']
            state.plugin.hookUnrecognizedCommand(
                (code) => {
                    assert.equal(code, OK)
                    assert.equal(state.connection.relaying, false)
                    assert.equal(state.connection.notes.authLoginUserlogin, 'test')
                    assert.equal(state.connection.notes.authLoginAskedLogin, true)

                    state.plugin.hookUnrecognizedCommand(
                        (code) => {
                            assert.equal(code, OK)
                            assert.equal(state.connection.relaying, true)
                            assert.equal(state.connection.notes.authLoginUserlogin, null)
                            assert.equal(state.connection.notes.authLoginAskedLogin, false)

                            state.plugin.hookUnrecognizedCommand(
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
        beforeEach(_setUp)

        it('hexi', () => {
            assert.equal(state.plugin.hexi(512), 200)
            assert.equal(state.plugin.hexi(8), 8)
        })
    })

    describe('constrain_sender', () => {
        beforeEach(_setUp)

        it('constrain_sender, domain match', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
            state.mfrom = new Address('user@example.com')
            state.connection.results.add({ name: 'auth' }, { user: 'user@example.com' })
            state.plugin.constrainSender(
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
            state.plugin.constrainSender(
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
            state.plugin.constrainSender(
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

import { Address as Address } from 'address-rfc2821'
import assert from 'assert'
import fixtures from '@tarakamail/test-fixtures'
import ResultStore from '@tarakamail/results'

const testState = {}

// node.js built-in modules

// npm modules


beforeEach(() => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
    testState.plugin = new fixtures.plugin('dmarc-perl');
    // console.log(testState.plugin.config);
    done();  // if a test hangs, assure you called done()

}))

describe('dmarc-perl', () => {
    it('loads', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
        assert.ok(testState.plugin);
        done();

}))
})

describe('load_dmarc_perl_ini', () => {
    it('loads dmarc-perl.ini from config/dmarc-perl.ini', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
        testState.plugin.load_dmarc_perl_ini();
        assert.ok(testState.plugin.cfg);
        done();

}))

    it('initializes port', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
        testState.plugin.load_dmarc_perl_ini();
        assert.equal(testState.plugin.cfg.main.port, '8080', testState.plugin.cfg);
        done();

}))
})

function getConnection () {
    const conn = fixtures.connection.createConnection();
    conn.transaction = fixtures.transaction.createTransaction();
    conn.remote = { ip: '1.2.3.4' }
    conn.transaction.rcpt_to.push(new Address('recipient@example.com'));
    conn.transaction.mail_from = new Address('sender@example.com');
    conn.transaction.header.add('From', 'Mock Sender <sender@example.com')
    conn.transaction.results = new ResultStore(conn.transaction);
    conn.transaction.notes.dkim_results = [];
    return conn;
}

describe('assemble_HTTP_POST', () => {
    const expected = {"source_ip":"1.2.3.4","envelope_to":"example.com","envelope_from":"example.com","header_from_raw":"Mock Sender <sender@example.com","dkim":[],"spf":[]};

    beforeAll(() => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
        testState.connection = getConnection()
        done();

}))

    it('assembles Mail::DMARC request from Haraka connection', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
        testState.plugin.assemble_HTTP_POST(testState.connection).then((req) => {
            assert.deepEqual(JSON.parse(req), expected);
            // console.log(r);
            done();
        }).catch(done);

}))
})

// const plugin = this doesn't work inside a promise running as plugin
// for now, not exported
describe.skip('get_http_opts', function () {

    const expected = {
        host: '127.0.0.1',
        port: '8080',
        method: 'POST',
        path: '/dmarc/json/validate',
        headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'Content-Length': 152
        }
    }

    beforeAll(() => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
        testState.connection = getConnection()
        done();

}))

    it('returns a HTTP request object', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
        testState.plugin.assemble_HTTP_POST(testState.connection).then(testState.plugin.get_http_opts).then((r) => {
            assert.deepEqual(r, expected);
            done();
        }).catch(done)

}))
})

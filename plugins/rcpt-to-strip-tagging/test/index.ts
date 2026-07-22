import { Address as Address } from 'address-rfc2821'

import assert from 'assert'
import fixtures from '@tarakamail/test-fixtures'

const stripTag = new fixtures.plugin('index');

describe('strip_tagging', () => {
    it('strips tags using + as delimiter', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
        stripTest('<user+tag@example.com>', 'user+tag', 'user', done);

}));
    it('strips tags using - as delimiter', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
        stripTest('<user-tag@example.com>', 'user-tag', 'user', done);

}));
    it('leaves untagged email addresses alone', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
        stripTest('<user@example.com>', 'user', 'user', done);

}));
});

function stripTest (email, before, after, done) {
    const connection = fixtures.connection.createConnection();
    connection.initTransaction();
    const txn = connection.transaction;

    txn.rcptTo[0] = new Address(email);
    assert.equal(txn.rcptTo[0].user, before);

    stripTag.hookQueue(afterHook, connection);

    function afterHook () {
        assert.equal(txn.rcptTo[0].user, after);
        done();
    }
}

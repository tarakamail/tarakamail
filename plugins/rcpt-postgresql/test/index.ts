import assert from 'assert'
import fixtures from '@tarakamail/test-fixtures'


describe('rcpt-postgresql', function () {
    it('loads', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
        const plugin = new fixtures.plugin('rcpt-postgresql');
        // console.log(plugin);
        assert.ok(plugin);
        done();

}));

    it('registers', () => new Promise((resolve, reject) => {
  const done = (error) => (error ? reject(error) : resolve())
        const plugin = new fixtures.plugin('rcpt-postgresql');
        assert.equal(typeof plugin.register, 'function');
        plugin.register();
        assert.ok(plugin.sqlQuery);
        // console.log(plugin);
        done();

}));
});

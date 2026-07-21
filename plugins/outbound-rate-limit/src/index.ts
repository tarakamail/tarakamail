import constants from '@tarakamail/constants'

import * as redis from 'redis'

const redis_host = '127.0.0.1:6379';

function register() {
    const plugin = this;

    plugin.load_config();
    plugin.init_redis();

    plugin.register_hook('send_email', 'increment_limit');
    plugin.register_hook('delivered',  'decrement_limit');
    plugin.register_hook('deferred',   'decrement_limit');
    plugin.register_hook('bounce',     'decrement_limit');
}

function increment_limit(next, hmail) {
    const plugin = this;

    const rkey = `outbound-rate-limit:${  hmail.domain}`;
    plugin.redis_client.hincrby(rkey, 'TOTAL', 1);
    plugin.redis_client.hget(rkey, 'TOTAL', function (err, count) {
        if (err) {
            plugin.logerror(`Failed to get value from redis: ${  err}`);
            return next(); // just deliver
        }
        count = parseInt(count, 10);
        if (plugin.cfg.limits[hmail.domain]) {
            const limit = parseInt(plugin.cfg.limits[hmail.domain], 10);
            if (limit && count > limit) {
                return next(constants.delay, plugin.delay);
            }
        }
        return next();
    });
}

function decrement_limit(next, hmail) {

    const rkey = `outbound-rate-limit:${  hmail.domain}`;
    this.redis_client.hincrby(rkey, 'TOTAL', -1);
    return next();
}

function load_config() {
    const plugin = this;

    plugin.cfg = plugin.config.get('outbound_rate_limit.ini', {
        booleans: [],
    }, function () {
        plugin.load_config();
    });

    plugin.delay = plugin.cfg.main.delay || 30;

    if (plugin.cfg.main.redis_host &&
        plugin.cfg.main.redis_host !== plugin.redis_host) {
        plugin.redis_host = plugin.cfg.main.redis_host;
        plugin.loginfo(`set redis host to: ${  plugin.redis_host}`);
    }
};

function init_redis() {
    if (this.redis_client) { return; }

    const host_port = this.redis_host.split(':');
    const host = host_port[0] || '127.0.0.1';
    const port = parseInt(host_port[1], 10) || 6379;

    this.redis_client = redis.createClient(port, host);
    this.redis_client.on('error', (err) => {
        this.logerror(`Redis error: ${  err}`);
        this.redis_client.quit();
        this.redis_client = null; // should force a reconnect
        // not sure if that's the right thing but better than nothing...
    });
};

function shutdown() {
    clearInterval(this._interval);
    if (this.redis_client) {
        this.redis_client.end();
        this.redis_client = null;
    }
};

export { decrement_limit, increment_limit, init_redis, load_config, redis_host, register, shutdown }

const plugin = { decrement_limit, increment_limit, init_redis, load_config, redis_host, register, shutdown }
export default plugin

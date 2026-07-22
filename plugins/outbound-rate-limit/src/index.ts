import constants from '@tarakamail/core/constants'

import * as redis from 'redis'

const redisHost = '127.0.0.1:6379';

function register() {
    const plugin = this;

    plugin.loadConfig();
    plugin.initRedis();

    plugin.registerHook('send_email', 'increment_limit');
    plugin.registerHook('delivered',  'decrement_limit');
    plugin.registerHook('deferred',   'decrement_limit');
    plugin.registerHook('bounce',     'decrement_limit');
}

function incrementLimit(next, hmail) {
    const plugin = this;

    const rkey = `outbound-rate-limit:${  hmail.domain}`;
    plugin.redisClient.hincrby(rkey, 'TOTAL', 1);
    plugin.redisClient.hget(rkey, 'TOTAL', function (err, count) {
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

function decrementLimit(next, hmail) {

    const rkey = `outbound-rate-limit:${  hmail.domain}`;
    this.redisClient.hincrby(rkey, 'TOTAL', -1);
    return next();
}

function loadConfig() {
    const plugin = this;

    plugin.cfg = plugin.config.get('outbound_rate_limit.ini', {
        booleans: [],
    }, function () {
        plugin.loadConfig();
    });

    plugin.delay = plugin.cfg.main.delay || 30;

    if (plugin.cfg.main.redisHost &&
        plugin.cfg.main.redisHost !== plugin.redisHost) {
        plugin.redisHost = plugin.cfg.main.redisHost;
        plugin.loginfo(`set redis host to: ${  plugin.redisHost}`);
    }
};

function initRedis() {
    if (this.redisClient) { return; }

    const hostPort = this.redisHost.split(':');
    const host = hostPort[0] || '127.0.0.1';
    const port = parseInt(hostPort[1], 10) || 6379;

    this.redisClient = redis.createClient(port, host);
    this.redisClient.on('error', (err) => {
        this.logerror(`Redis error: ${  err}`);
        this.redisClient.quit();
        this.redisClient = null; // should force a reconnect
        // not sure if that's the right thing but better than nothing...
    });
};

function shutdown() {
    clearInterval(this._interval);
    if (this.redisClient) {
        this.redisClient.end();
        this.redisClient = null;
    }
};

export { decrementLimit, incrementLimit, initRedis, loadConfig, redisHost, register, shutdown }

const plugin = { decrementLimit, incrementLimit, initRedis, loadConfig, redisHost, register, shutdown }
export default plugin

import { createRequire } from 'node:module'
import fs from 'node:fs'
const require = createRequire(import.meta.url)

function register() {
    const plugin = this;

    try {
        plugin.imap = require('imap');
    }
    catch (ignore) {}

    if (!plugin.imap) {
        plugin.logerror('imap library not found, try \'npm -g install imap\' or \'npm install imap\' in your configuration directory to install it');
        return;
    }

    plugin.inherits('auth/auth_base');
    plugin.loadImapIni();
};

function loadImapIni() {
    const plugin = this;
    plugin.cfg = plugin.config.get('auth_imap.ini', {
        booleans: [
            '-main.tls',
            '-main.rejectUnauthorized'
        ],
    },
    function () {
        plugin.loadImapIni();
    });
};

function hookCapabilities(next, connection) {
    // Don't offer AUTH capabilities by default unless session is encrypted
    if (connection.tls.enabled) {
        const methods = ['PLAIN', 'LOGIN'];
        connection.capabilities.push(`AUTH ${  methods.join(' ')}`);
        connection.notes.allowedAuthMethods = methods;
    }
    next();
};

const caCache = {}
function checkPlainPasswd(connection, user, passwd, cb) {
    const plugin = this;
    let traceImap = false;
    const domain = (user.split('@'))[1];
    let sect = plugin.cfg.main;
    let sectionName = 'main';
    if (domain && plugin.cfg[domain]) {
        sect = plugin.cfg[domain];
        sectionName = domain;
    }

    const config = {
        user,
        password: passwd,
        host: 'localhost',
        port: 143,
        tls: sect.tls,
        tlsOptions: {
            rejectUnauthorized: sect.rejectUnauthorized
        }
    };

    if (sect.traceImap == 'true') {
        traceImap = true;
        config.debug = function (info) {
            connection.logdebug(plugin, info);
        }
    }
    if (sect.host) {
        config.host = sect.host;
    }
    if (sect.port) {
        config.port = sect.port;
    }
    if (sect.ca) {
        if (!caCache[sectionName]) {
            caCache[sectionName] = fs.readFileSync(sect.ca);
        }
        config.tlsOptions.ca = [caCache[sectionName]];
    }
    if (sect.connTimeout) {
        config.connTimeout = parseInt(sect.connTimeout, 10);
    }
    if (sect.authTimeout) {
        config.authTimeout = parseInt(sect.authTimeout, 10);
    }

    if (sect.users) {
        if (sect.users.split(/\s*,\s*/).indexOf((user.split('@'))[0]) < 0) {
            connection.loginfo(plugin, `AUTH user="${  user
            }" is not allowed to authenticate by imap`
            );
            return cb(false);
        }
    }

    const client = new plugin.imap(config);

    let message = `section="${  sectionName  }" host="${
        config.host  }" port="${  config.port  }" tls=${  config.tls}`;
    if (config.tlsOptions) {
        message += ` rejectUnauthorized=${  config.tlsOptions
            .rejectUnauthorized}`;
    }
    if (config.connTimeout) {
        message += ` connTimeout=${  config.connTimeout}`;
    }
    if (config.authTimeout) {
        message += ` authTimeout=${  config.authTimeout}`;
    }
    connection.logdebug(plugin, message);

    client.once('ready', function () {

        connection.loginfo(plugin, `AUTH user="${  user
        }" success=true`);
        if (traceImap) {
            connection.logdebug(plugin, client);
        }
        client.end();
        return cb(true);
    });

    client.once('error', function (err) {
        connection.loginfo(plugin, `AUTH user="${  user
        }" success=false error="${  err.message  }"`);
        if (traceImap) {
            connection.logdebug(plugin, client);
        }
        return cb(false);
    });

    client.connect();
};

export { checkPlainPasswd, hookCapabilities, loadImapIni, register }

const plugin = { checkPlainPasswd, hookCapabilities, loadImapIni, register }
export default plugin

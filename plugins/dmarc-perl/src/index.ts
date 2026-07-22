import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)

import http from 'http'
import addrparser from 'address-rfc2822'

// DMARC for Haraka  (using Mail::DMARC HTTP service)

// const Address    = require('address-rfc2821').Address;

let host = '127.0.0.1';
let port = '8080';

function register() {
    this.loadDmarcPerlIni();
}

function loadDmarcPerlIni() {

    this.cfg = this.config.get('dmarc-perl.ini', {
        booleans: [
            '-main.reject',
        ],
    },
    () => {
        this.loadDmarcPerlIni();
    });

    if (this.cfg.main.host) { host = this.cfg.main.host; }
    if (this.cfg.main.port) { port = this.cfg.main.port; }
}

function getDkimPluginResults (txn, body) {
    if (!txn.notes.dkimResults) return;

    for (const d of txn.notes.dkimResults) {
        if (!d.domain || !d.selector || !d.result) continue;
        body.dkim.push({
            domain:   d.domain,
            selector: d.selector,
            result:   d.result,
        });
    }
}

function getSpamassassinDkim (txn, body) {

    if (!txn.notes.spamassassin) return;

    const saTests = txn.notes.spamassassin.tests;
    if (!saTests) return;

    if (!/dkimSigned/.test(saTests)) return;

    if (/dkimValidAu/.test(saTests)) {
        body.dkim.push({
            domain: (addrparser.parse(body.headerFromRaw))[0].host(),
            selector: 'spamassassin',
            result: 'pass',
        });
    }
}

function getRspamdDkim (txn, body) {

    // check rspamd symbols
    const rspamd = txn.results.get('rspamd');
    if (rspamd && rspamd.symbols) {
        if (rspamd.symbols.rDkimAllow !== undefined) {
            body.dkim.push({
                domain: (addrparser.parse(body.headerFromRaw))[0].host(),
                selector: 'rspamd',
                result: 'pass',
            })
        }
        if (rspamd.symbols.rDkimReject !== undefined) {
            body.dkim.push({
                domain: (addrparser.parse(body.headerFromRaw))[0].host(),
                selector: 'rspamd',
                result: 'fail',
            })
        }
    }
}

function getSpfResults (connection, body) {

    const txn = connection.transaction;

    // SPF mfrom
    if (txn) {
        const mfSpf = txn.results.get('spf');
        if (mfSpf) body.spf.push({ scope: 'mfrom', result: mfSpf.result, domain: mfSpf.domain });
    }

    // SPF helo
    const hSpf = connection.results.get('spf');
    if (hSpf) body.spf.push({ scope: 'helo', result: hSpf.result, domain: hSpf.domain });
}

function getRspamdSpf (txn, body) {

    if (body.spf.length) return;  // already got results

    // no results, check rspamd symbols
    const rspamd = txn.results.get('rspamd');
    if (rspamd && rspamd.symbols) {
        if (rspamd.symbols.rSpfAllow !== undefined) {
            body.spf.push({
                result: 'Pass', domain: txn.mailFrom.host
            })
        }
        if (rspamd.symbols.rSpfFail !== undefined) {
            body.spf.push({ result: 'Fail', domain: txn.mailFrom.host })
        }
    }
}

function getSpamassassinSpf (txn, body) {

    // no results yet
    if (body.spf.length) return;
    if (!txn.notes.spamassassin) return;

    const saTests = txn.notes.spamassassin.tests;
    if (!saTests) return;

    if (/spfPass/.test(saTests)) {
        body.spf.push({ result: 'Pass', domain: txn.mailFrom.host })
    }
    if (/spfFail/.test(saTests)) {
        body.spf.push({ result: 'Fail', domain: txn.mailFrom.host })
    }
}

function assembleHttpPost(connection) {

    return new Promise((resolve, reject) => {
        const txn = connection.transaction;
        const body = {
            sourceIp:       connection.remote.ip,
            envelopeTo:     txn.rcptTo[0].host,
            envelopeFrom:   txn.mailFrom.host,
            headerFromRaw: txn.header.getDecoded('From'),
            dkim:            [],
            spf : [
                /* { domain => 'example.com', scope => 'mfrom', result => 'pass' } */
            ],
        };

        // populate DKIM results from...
        getDkimPluginResults(txn, body);
        getRspamdDkim(txn, body);
        getSpamassassinDkim(txn, body);

        // populate SPF results from...
        getSpfResults(connection, body);  // SPF plugin
        getRspamdSpf(txn, body);          // rspamd
        getSpamassassinSpf(txn, body);    // Spamassassin

        resolve(JSON.stringify(body));
    })
}

function getHttpOpts (mdString) {
    return new Promise(resolve => {
        resolve({
            host,
            port,
            method: 'POST',
            path: '/dmarc/json/validate',
            headers: {
                'Content-Type': 'application/json; charset=utf-8',
                'Content-Length': Buffer.byteLength(mdString),
            }
        })
    })
}

function getJSON(postData) {

    return new Promise((resolve, reject) => {

        getHttpOpts(postData).then(httpOpts => {

            const req = http.request(httpOpts, (res) => {

                if (res.statusCode !== 200) {
                    reject(new Error(`Not 200 result code: ${res.statusCode}`));
                    return;
                }

                res.setEncoding('utf8');
                let responseStr = '';

                res.on('data', (chunk) => { responseStr += chunk; })

                res.on('end', () => {

                    try {
                        const resObj = JSON.parse(responseStr);
                        resolve(resObj);
                    }
                    catch (e) {
                        reject(new Error(`error parsing JSON: ${e}`));
                    }
                })
            })

            req.on('error', e => { reject(e) })

            req.write(postData)
            req.end();

        }).catch(reject);
    })
}

function hookDataPost(next, connection) {
    const plugin = this;

    plugin.assembleHttpPost(connection)
        .then(plugin.getJSON)
        .then(dmarc => {

            if (!connection.transaction) return next();

            let authPub = '';
            if (dmarc.published) {
                authPub = `(p=${dmarc.published.p} d=${dmarc.published.domain})`;
            }

            connection.transaction.results.add(plugin, {
                dmarc:       dmarc.result,
                disposition: dmarc.disposition,
            });
            if (dmarc.dkim) {
                connection.transaction.results.add(plugin, { dkim: dmarc.dkim });
            }
            if (dmarc.spf) {
                connection.transaction.results.add(plugin, { spf: dmarc.spf });
            }

            if (dmarc.result === 'pass') {
                connection.transaction.results.add(plugin, { pass: authPub, emit: true });
                connection.authResults(`dmarc=pass ${authPub}`);
            }
            else {
                if (dmarc.published) {      // DMARC alignment failed
                    connection.transaction.results.add(plugin, { fail: authPub, emit: true });
                    connection.authResults(`dmarc=fail ${authPub}`);
                }
                if (dmarc.reason) {
                    for (const reason of dmarc.reason) {
                        connection.transaction.results.add(plugin, { msg: `${reason.type}:${reason.comment}`, emit: true });
                    }
                }
            }

            next();
        })
        .catch(e => {
            if (connection.transaction) {
                connection.transaction.results.add(plugin, {err: e.message});
            }
            connection.logerror(plugin, `error: ${e.message}`);
            next();
        })
}

export { assembleHttpPost, getJSON, hookDataPost, loadDmarcPerlIni, register }

const plugin = { assembleHttpPost, getJSON, hookDataPost, loadDmarcPerlIni, register }
export default plugin

import { PassThrough } from 'stream'

import { hookMail as authHookMail, hookDataPost as authHookDataPost } from './auth'

async function mail(plugin, connection, params) {
    const txn = connection.transaction;
    if (!txn) {
        return false;
    }

    const from = params[0];
    txn.notes.sender = from.address();

    plugin.loggelf({
        shortMessage: '[MAIL FROM:' + txn.notes.sender + '] ' + txn.uuid,

        _mailAction: 'mail_from',
        _from: txn.notes.sender,
        _queueId: txn.uuid,
        _ip: connection.remote.ip,
        _proto: txn.notes.transmissionType
    });

    // SPF check
    await authHookMail(plugin, connection, params);
}

function dataPost(next, plugin, connection) {
    const txn = connection?.transaction;
    if (!txn) {
        return next();
    }

    const stream = new PassThrough();
    authHookDataPost(stream, plugin, connection)
        .then(() => {
            next();
        })
        .catch(err => {
            connection.logerror(plugin, err.message);
            next();
        });

    txn.messageStream.pipe(stream, { lineEndings: '\r\n' });
}

const moduleApi = { mail, dataPost }
export default moduleApi
export { mail, dataPost }

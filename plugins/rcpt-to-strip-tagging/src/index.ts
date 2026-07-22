function hookQueue(next, connection) {
    const txn = connection.transaction;
    for (let i=0; i<txn.rcptTo.length; i++) {
        connection.logdebug(`Address before: ${txn.rcptTo[i].format()}`);
        txn.rcptTo[i].user = txn.rcptTo[i].user.replace(/[+-].*?$/, '');
        connection.logdebug(`Address after: ${txn.rcptTo[i].format()}`);
    }
    next();
}

export { hookQueue }

const plugin = { hookQueue }
export default plugin

import pg from 'pg'
import util from 'util'

import constants from '@tarakamail/constants'
/**
 * @author Thihara Neranjya
 *
 * Plugin to validate the email recipient via a posgresql database.
 */


function register() {
    this.logdebug("Initializing rcpt_to postgresql plugin.");
    const config = this.config.get('rcpt-postgresql.json');

    const dbConfig = {
        user: config.user,
        database: config.database,
        password: config.password,
        host: config.host,
        port: config.port,
        max: config.max,
        idleTimeoutMillis: config.idleTimeoutMillis
    };

    //Initialize the connection pool.
    this.pool = new pg.Pool(dbConfig);

    /**
     * If an error is encountered by a client while it sits idle in the pool the pool itself will emit an
     * error event with both the error and the client which emitted the original error.
     */
    this.pool.on('error', function (err, client) {
        this.logerror('Idle client error. Probably a network issue or a database restart.'
            + err.message + err.stack);
    });

    this.sqlQuery = config.sqlQuery;
};

function hook_rcpt(next, connection, params) {
    const rcpt = params[0];

    this.logdebug("Checking validity of " + util.inspect(params[0]));

    this.is_user_valid(rcpt.user, function (isValid) {
        if (isValid) {
            connection.logdebug("Valid email recipient. Continuing...", this);
            next();
        }
        else {
            connection.logdebug("Invalid email recipient. DENY email receipt.", this);
            next(constants.DENY, "Invalid email address.");
        }
    });
};

function shutdown() {
    this.loginfo("Shutting down validity plugin.");
    this.pool.end();
};


function is_user_valid(userID, callback) {
    const plugin = this;

    plugin.pool.connect(function (conErr, client, done) {
        if (conErr) {
            plugin.logerror('Error fetching client from pool. ' + conErr);
            return callback(false);
        }

        client.query(plugin.sqlQuery,
            [userID], function (err, result) {

                //Release the client back to the pool by calling the done() callback.
                done();

                if (err) {
                    plugin.logerror('Error running query. ' + err);
                    return callback(false);
                }

                return callback(result.rows[0].exists);
            });
    });
};

export { hook_rcpt, is_user_valid, register, shutdown }

const plugin = { hook_rcpt, is_user_valid, register, shutdown }
export default plugin

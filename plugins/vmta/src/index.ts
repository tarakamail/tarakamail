import os from 'node:os'
import ipModule from 'ip'
// virtual_mta
//------------

//TODO: Uncomment this two lines in the real life-----
//var outbound    = require('./outbound');
//var constants = require('@tarakamail/constants');
//------------------------------------------------
var ip          = ipModule.address(); //Main ip of local server
var host        = os.hostname().replace(/\\/, '\\057').replace(/:/, '\\072'); //Server hostname

function register() {
    var plugin = this;

    plugin.load_vmta_ini();

    plugin.register_hook('init_master', 'init_interfaces');
    plugin.register_hook('init_child', 'init_interfaces');
    plugin.register_hook('queue_outbound', 'outbound');
    plugin.register_hook('pre_send_trans_email', 'before_send');
};

function load_vmta_ini() {
    var plugin = this;

    plugin.loginfo("VMTA configs are fully loaded from 'vmta.ini'.");

    plugin.cfg = plugin.config.get("vmta.ini", function () {
        plugin.register();
    });

    plugin.loginfo(plugin.cfg);
};

//Define localAddresses at start-up
function init_interfaces(next)  {
    this.server.notes.interfaces = localAddresses();
    return next();
};

function outbound(next, connection) {
    checkVmtaParams(next, this, connection, "outbound");
};

function before_send(next, connection) {
    if ( !connection.transaction.notes.hasOwnProperty("vmta_checked") )
        checkVmtaParams(next, this, connection, "before_send");
    else
        return next();
};

//Deny with passed message
var denyWithMsg = function (context, next, msg) {
    context.logerror(msg);
    context.loginfo("----------- VMTA plugin LOG END -----------");
    context.loginfo("");

    return next(DENY, msg);
};

//Get list of local addresses
var localAddresses = function () {

    var interfaces = os.networkInterfaces();
    var addresses = [];

    for (var k in interfaces)
    {
        for (var k2 in interfaces[k])
        {
            var address = interfaces[k][k2];

            if (address.family === "IPv4" && !address.internal) {
                addresses.push(address.address);
            }
        }
    }

    return addresses;
};

//Check if the 'x-vmta' parameter is passed then retrieve the 'ip/host' else return the default ones
var checkVmtaParams = function (next, plugin, connection, type){
    var transaction = connection.transaction;
    const server = plugin.server

    plugin.loginfo("");
    plugin.loginfo("----------- VMTA plugin LOG START -----------");

    //Set the flag param 'vmta_checked' to avoid duplicate check in the both hooks
    connection.transaction.notes.vmta_checked = true;

    if ( transaction.header.headers.hasOwnProperty("x-vmta") )
    {
        //Get 'x-vmta' from the header
        const vmta = transaction.header.headers["x-vmta"][0].replace("\n", "");

        //Check if The specified VMTA is defined in the config file
        if ( plugin.cfg.hasOwnProperty(vmta) )
        {
            var vmta_entry = plugin.cfg[vmta];

            //Check if the VMTA entry from the config file has the property 'ip'
            if ( vmta_entry.hasOwnProperty("ip") )
            {
                //Check if the specified ip belong to the server network interfaces
                if ( server.notes.interfaces.indexOf(vmta_entry.ip) > -1 ) {
                    connection.transaction.notes.outbound_ip = vmta_entry.ip;
                } else {
                    return denyWithMsg(plugin, next, "Please correct any configuration file errors (The specified 'ip' doesn't belong to this server).");
                }
            } else {
                return denyWithMsg(plugin, next, "Please correct any configuration file errors (The 'ip' property does not exist).");
            }


            //Check if the VMTA entry from the config file has the property 'host'
            if ( vmta_entry.hasOwnProperty("host") ) {
                connection.transaction.notes.outbound_helo = vmta_entry.host;
            } else {
                return denyWithMsg(plugin, next, "Please correct any configuration file errors (The 'host' property does not exist).");
            }

            //Remove parameter from the header
            transaction.remove_header("x-vmta");

            plugin.loginfo("'x-vmta' Found '"+vmta+"'");
        } else {
            return denyWithMsg(plugin, next, "The specified Virtual VMTA '"+vmta+"' does not exist.");
        }
    } else {
        connection.transaction.notes.outbound_ip   = ip;
        connection.transaction.notes.outbound_helo = host;

        plugin.loginfo("No 'x-vmta' Found.");
    }

    plugin.loginfo("Outbound IP : "+connection.transaction.notes.outbound_ip);
    plugin.loginfo("Outbound HOST : "+connection.transaction.notes.outbound_helo);

    //Setting the header to notes before sent, we may need it in 'delivered/bounce/deferred' hooks
    connection.transaction.notes.header = connection.transaction.header;

    if ( type == 'outbound' ) {
        outbound.send_email(connection.transaction, next);

        plugin.loginfo("----------- VMTA plugin LOG END -----------");
        plugin.loginfo("");
    } else {
        plugin.loginfo("----------- VMTA plugin LOG END -----------");
        plugin.loginfo("");

        return next();
    }

};
export { before_send, init_interfaces, load_vmta_ini, outbound, register }

const plugin = { before_send, init_interfaces, load_vmta_ini, outbound, register }
export default plugin

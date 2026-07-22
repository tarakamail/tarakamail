import utils from "@tarakamail/core/utils"

// Enhanced Status Codes, see RFCs in README#References
const enumStatusCodes = [
  [ // X.0.XXX Other or Undefined Status        (unspecified)
    "Other undefined status",                                          // X.0.0
  ],
  [ // X.1.XXX Addressing Status                (addr_*)        RFC 3463, 3886, 7505
    "Other address status",                                            // X.1.0
    "Bad destination mailbox address",                                 // X.1.1
    "Bad destination system address",                                  // X.1.2
    "Bad destination mailbox address syntax",                          // X.1.3
    "Destination mailbox address ambiguous",                           // X.1.4
    "Destination address valid",                                       // X.1.5
    "Destination mailbox has moved, No forwarding address",            // X.1.6
    "Bad sender's mailbox address syntax",                             // X.1.7
    "Bad sender's system address",                                     // X.1.8
    "Message relayed to non-compliant mailer",                         // X.1.9  RFC 3886
    "Recipient address has null MX",                                   // X.1.10 RFC 7505
  ],
  [ // X.2.XXX Mailbox Status                   (mbox_*)
    "Other or undefined mailbox status",                               // X.2.0
    "Mailbox disabled, not accepting messages",                        // X.2.1
    "Mailbox full",                                                    // X.2.2
    "Message length exceeds administrative limit",                     // X.2.3
    "Mailing list expansion problem",                                  // X.2.4
  ],
  [ // X.3.XXX Mail System Status               (sys_*)         RFC 3463, 6710
    "Other or undefined mail system status",                           // X.3.0
    "Mail system full",                                                // X.3.1
    "System not accepting network messages",                           // X.3.2
    "System not capable of selected features",                         // X.3.3
    "Message too big for system",                                      // X.3.4
    "System incorrectly configured",                                   // X.3.5
    "Requested priority was changed",                                  // X.3.6  RFC 6710
  ],
  [ // X.4.XXX Network and Routing Status       (net_*)
    "Other or undefined network or routing status",                    // X.4.0
    "No answer from host",                                             // X.4.1
    "Bad connection",                                                  // X.4.2
    "Directory server failure",                                        // X.4.3
    "Unable to route",                                                 // X.4.4
    "Mail system congestion",                                          // X.4.5
    "Routing loop detected",                                           // X.4.6
    "Delivery time expired",                                           // X.4.7
  ],
  [ // X.5.XXX Mail Delivery Protocol Status    (proto_*)
    "Other or undefined protocol status",                              // X.5.0
    "Invalid command",                                                 // X.5.1
    "Syntax error",                                                    // X.5.2
    "Too many recipients",                                             // X.5.3
    "Invalid command arguments",                                       // X.5.4
    "Wrong protocol version",                                          // X.5.5
    "Authentication Exchange line is too long",                        // X.5.6
  ],
  [ // X.6.XXX Message Content or Media Status  (media_*)
    "Other or undefined media error",                                  // X.6.0
    "Media not supported",                                             // X.6.1
    "Conversion required and prohibited",                              // X.6.2
    "Conversion required but not supported",                           // X.6.3
    "Conversion with loss performed",                                  // X.6.4
    "Conversion failed",                                               // X.6.5
    "Message content not available",                                   // X.6.6  RFC 4468
  ],
  [ // X.7.XXX Security or Policy Status        (sec_*)         RFC 3463, 4954, 5248, 6710, 7293, 7372, 7505
    "Other or undefined security status",                              // X.7.0
    "Delivery not authorized, message refused",                        // X.7.1
    "Mailing list expansion prohibited",                               // X.7.2
    "Security conversion required but not possible",                   // X.7.3
    "Security features not supported",                                 // X.7.4
    "Cryptographic failure",                                           // X.7.5
    "Cryptographic algorithm not supported",                           // X.7.6
    "Message integrity failure",                                       // X.7.7
    "Authentication credentials invalid",                              // X.7.8  RFC 4954
    "Authentication mechanism is too weak",                            // X.7.9  RFC 4954
    "Encryption Needed",                                               // X.7.10 RFC 5248
    "Encryption required for requested authentication mechanism",       // X.7.11 RFC 4954
    "A password transition is needed",                                 // X.7.12 RFC 4954
    "User Account Disabled",                                           // X.7.13 RFC 5248
    "Trust relationship required",                                     // X.7.14 RFC 5248
    "Priority Level is too low",                                       // X.7.15 RFC 6710
    "Message is too big for the specified priority",                   // X.7.16 RFC 6710
    "Mailbox owner has changed",                                       // X.7.17 RFC 7293
    "Domain owner has changed",                                        // X.7.18 RFC 7293
    "RRVS test cannot be completed",                                   // X.7.19 RFC 7293
    "No passing DKIM signature found",                                 // X.7.20 RFC 7372
    "No acceptable DKIM signature found",                              // X.7.21 RFC 7372
    "No valid author-matched DKIM signature found",                    // X.7.22 RFC 7372
    "SPF validation failed",                                           // X.7.23 RFC 7372
    "SPF validation error",                                            // X.7.24 RFC 7372
    "Reverse DNS validation failed",                                   // X.7.25 RFC 7372
    "Multiple authentication checks failed",                           // X.7.26 RFC 7372
    "Sender address has null MX",                                      // X.7.27 RFC 7505
  ]
];

class DSN {
  constructor (code, msg, def, subject, detail) {
    this.code = (/^[245]\d{2}/.exec(code)) ? code : def || 450;
    this.msg = msg;
    this.cls = parseInt(String(this.code)[0]);
    this.sub = subject || 0;
    this.det = detail || 0;
    this.defaultMsg = ((enumStatusCodes[this.sub]) ? enumStatusCodes[this.sub][this.det] : '') || '';

    // multi-line replies — copy the array (C1) and sanitize each element
    if (Array.isArray(this.msg)) {
      this.reply = [];
      for (const m of this.msg.map((msg) => utils.sanitize(msg))) {
        this.reply.push(`${[this.cls, this.sub, this.det].join('.')} ${m}`);
      }
      return
    }

    this.reply = `${[this.cls, this.sub, this.det].join('.')} ${utils.sanitize(this.msg || this.defaultMsg)}`;
  }

  toString () {
    return Array.isArray(this.reply) ? this.reply.join('\n') : this.reply;
  }

  static create (code, msg, subject, detail) {
    return new DSN(code, msg, null, subject, detail);
  }

  static unspecified (msg, code) {                  return new DSN(code, msg, 450, 0, 0); }

  // addr_*
  static addrUnspecified (msg, code) {             return new DSN(code, msg, 450, 1, 0); }
  static addrBadDestMbox (msg, code) {           return new DSN(code, msg, 550, 1, 1); }
  static noSuchUser (msg, code) {                 return new DSN(code, msg || 'No such user', 550, 1, 1); }
  static addrBadDestSystem (msg, code) {         return new DSN(code, msg, 550, 1, 2); }
  static addrBadDestSyntax (msg, code) {         return new DSN(code, msg, 550, 1, 3); }
  static addrDestAmbigous (msg, code) {           return new DSN(code, msg, 450, 1, 4); }
  static addrRcptOk (msg, code) {                 return new DSN(code, msg, 250, 1, 5); }
  static addrMboxMoved (msg, code) {              return new DSN(code, msg, 550, 1, 6); }
  static addrBadFromSyntax (msg, code) {         return new DSN(code, msg, 550, 1, 7); }
  static addrBadFromSystem (msg, code) {         return new DSN(code, msg, 550, 1, 8); }

  // mbox_*
  static mboxUnspecified (msg, code) {             return new DSN(code, msg, 450, 2, 0); }
  static mboxDisabled (msg, code) {                return new DSN(code, msg, 550, 2, 1); }
  static mboxFull (msg, code) {                    return new DSN(code, msg, 450, 2, 2); }
  static mboxMsgTooLong (msg, code) {            return new DSN(code, msg, 550, 2, 3); }
  static mboxListExpansionProblem (msg, code) {  return new DSN(code, msg, 450, 2, 4); }

  // sys_*
  static sysUnspecified (msg, code) {              return new DSN(code, msg, 450, 3, 0); }
  static sysDiskFull (msg, code) {                return new DSN(code, msg, 450, 3, 1); }
  static sysNotAcceptingMail (msg, code) {       return new DSN(code, msg, 450, 3, 2); }
  static sysNotSupported (msg, code) {            return new DSN(code, msg, 450, 3, 3); }
  static sysMsgTooBig (msg, code) {              return new DSN(code, msg, 550, 3, 4); }
  static sysIncorrectlyConfigured (msg, code) {   return new DSN(code, msg, 450, 3, 5); }

  // net_*
  static netUnspecified (msg, code) {              return new DSN(code, msg, 450, 4, 0); }
  static netNoAnswer (msg, code) {                return new DSN(code, msg, 450, 4, 1); }
  static netBadConnection (msg, code) {           return new DSN(code, msg, 450, 4, 2); }
  static netDirectoryServerFailed (msg, code) {  return new DSN(code, msg, 450, 4, 3); }
  static tempResolverFailed (msg, code) {         return new DSN(code, msg || 'Temporary address resolution failure', 450, 4, 3); }
  static netUnableToRoute (msg, code) {          return new DSN(code, msg, 550, 4, 4); }
  static netSystemCongested (msg, code) {         return new DSN(code, msg, 450, 4, 5); }
  static netRoutingLoop (msg, code) {             return new DSN(code, msg, 550, 4, 6); }
  static tooManyHops (msg, code) {                return new DSN(code, msg || 'Too many hops', 550, 4, 6); }
  static netDeliveryTimeExpired (msg, code) {    return new DSN(code, msg, 550, 4, 7); }

  // proto_*
  static protoUnspecified (msg, code) {            return new DSN(code, msg, 450, 5, 0); }
  static protoInvalidCommand (msg, code) {        return new DSN(code, msg, 550, 5, 1); }
  static protoSyntaxError (msg, code) {           return new DSN(code, msg, 550, 5, 2); }
  static protoTooManyRcpts (msg, code) {         return new DSN(code, msg, 450, 5, 3); }
  static protoInvalidCmdArgs (msg, code) {       return new DSN(code, msg, 550, 5, 4); }
  static protoWrongVersion (msg, code) {          return new DSN(code, msg, 450, 5, 5); }

  // media_*
  static mediaUnspecified (msg, code) {            return new DSN(code, msg, 450, 6, 0); }
  static mediaUnsupported (msg, code) {            return new DSN(code, msg, 550, 6, 1); }
  static mediaConvProhibited (msg, code) {        return new DSN(code, msg, 550, 6, 2); }
  static mediaConvUnsupported (msg, code) {       return new DSN(code, msg, 450, 6, 3); }
  static mediaConvLossy (msg, code) {             return new DSN(code, msg, 450, 6, 4); }
  static mediaConvFailed (msg, code) {            return new DSN(code, msg, 450, 6, 5); }

  // sec_*
  static secUnspecified (msg, code) {              return new DSN(code, msg || 'Other or undefined security status', 450, 7, 0); }
  static secUnauthorized (msg, code) {             return new DSN(code, msg, 550, 7, 1); }
  static badSenderIp (msg, code) {                return new DSN(code, msg || 'Bad sender IP', 550, 7, 1); }
  static relayingDenied (msg, code) {              return new DSN(code, msg || 'Relaying denied', 550, 7, 1); }
  static secListExpnProhibited (msg, code) {     return new DSN(code, msg, 550, 7, 2); }
  static secConvFailed (msg, code) {              return new DSN(code, msg, 550, 7, 3); }
  static secFeatureUnsupported (msg, code) {      return new DSN(code, msg, 550, 7, 4); }
  static secCryptoFailure (msg, code) {           return new DSN(code, msg, 550, 7, 5); }
  static secCryptoAlgoUnsupported (msg, code) {  return new DSN(code, msg, 450, 7, 6); }
  static secMsgIntegrityFailure (msg, code) {    return new DSN(code, msg, 550, 7, 7); }

  // RFC4954
  static authSucceeded (msg, code) {               return new DSN(code, msg || 'Authentication Succeeded', 235, 7, 0); }
  static authPassTransitionNeeded (msg, code) {  return new DSN(code, msg, 432, 7, 12); }
  static authTempFail (msg, code) {               return new DSN(code, msg || 'Temporary authentication failure', 454, 7, 0); }
  static authTooWeak (msg, code) {                return new DSN(code, msg, 534, 7, 9); }
  static authInvalid (msg, code) {                 return new DSN(code, msg, 535, 7, 8); }
  static authExchTooLong (msg, code) {           return new DSN(code, msg, 500, 5, 6)}
  static authRequired (msg, code) {                return new DSN(code, msg || 'Authentication required', 530, 7, 0); }
  static authCryptRequired (msg, code) {          return new DSN(code, msg, 538, 7, 11); }

  // RFC 7505 — null MX
  static addrNullMx (msg, code) {                 return new DSN(code, msg, 556, 1, 10); }
  static secNullMxSender (msg, code) {           return new DSN(code, msg, 550, 7, 27); }

  // RFC 7372 — email authentication
  static secDkimNoPass (msg, code) {             return new DSN(code, msg, 550, 7, 20); }
  static secDkimNotAcceptable (msg, code) {      return new DSN(code, msg, 550, 7, 21); }
  static secDkimNoAuthorMatch (msg, code) {     return new DSN(code, msg, 550, 7, 22); }
  static secSpfFail (msg, code) {                 return new DSN(code, msg, 550, 7, 23); }
  static secSpfError (msg, code) {                return new DSN(code, msg, 451, 7, 24); }
  static secRdnsFail (msg, code) {                return new DSN(code, msg, 550, 7, 25); }
  static secMultiAuthFail (msg, code) {          return new DSN(code, msg, 550, 7, 26); }
}

const api = DSN

export default api

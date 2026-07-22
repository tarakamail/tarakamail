import { arc } from 'mailauth/lib/arc/index.js'
import { dmarc } from 'mailauth/lib/dmarc/index.js'
import { spf as checkSpf } from 'mailauth/lib/spf/index.js'
import { dkimVerify } from 'mailauth/lib/dkim/verify.js'
import { bimi } from 'mailauth/lib/bimi/index.js'
import { parseReceived } from 'mailauth/lib/parse-received.js'
import { validateTagValueRecord } from 'mailauth/lib/tools.js'





import libmime from 'libmime'

async function hookMail(plugin, connection, params) {
    const txn = connection?.transaction;

    if (!txn) {
        return;
    }

    // Step 1. SPF

    const from = params[0];
    txn.notes.sender = txn.notes.sender || from?.address();

    let spfResult;

    try {
        const isRemotePrivate = connection.remote.isPrivate;

        spfResult = await checkSpf({
            resolver: plugin.resolver,
            ip: isRemotePrivate ? undefined : connection.remote.ip, // SMTP client IP (undefined for if remote is private network)
            helo: connection.hello?.host, // EHLO/HELO hostname
            sender: txn.notes.sender, // MAIL FROM address
            mta: connection.local?.host, // MX hostname
            maxResolveCount: plugin.cfg?.auth?.dns?.maxLookups
        });

        if (isRemotePrivate) {
            // given undefined IP as client IP in case client is from remote IP, SPF will default to neutral, replace with softfail and custom message
            spfResult.status.result = 'softfail';
            spfResult.status.comment = 'cannot assess local addresses';
            spfResult.header = `Received-SPF: softfail (cannot assess local addresses) client-ip=${connection.remote.ip};`;
            spfResult.info = `spf=softfail (cannot assess local addresses)`;
        }

        txn.notes.spfResult = spfResult;
    } catch (err) {
        txn.notes.spfResult = { error: err };
        connection.logerror(plugin, err.message);
        return;
    }

    if (spfResult.header) {
        txn.addLeadingHeader('Received-SPF', spfResult.header.substring(spfResult.header.indexOf(':') + 1).trim());
    }

    if (spfResult.info) {
        connection.authResults(spfResult.info);
    }
}

async function hookDataPost(stream, plugin, connection) {
    const txn = connection.transaction;

    const queueId = txn.uuid;

    const contentTypeHeaders = txn.header.getAll('Content-Type').map(line => libmime.parseHeaderValue(`${line}`));

    // Step 2. DKIM
    let dkimResult;
    try {
        dkimResult = await dkimVerify(stream, {
            resolver: plugin.resolver,
            sender: txn.notes.sender,
            seal: null,
            minBitLength: plugin.cfg?.auth?.minBitLength
        });
        txn.notes.dkimResult = dkimResult;

        for (const result of dkimResult?.results || []) {
            if (result.info) {
                connection.authResults(result.info);
            }
        }
    } catch (err) {
        txn.notes.dkimResult = { error: err };
        connection.logerror(plugin, err.message);
    }

    // Step 3. ARC
    let arcResult;
    if (dkimResult?.arc) {
        try {
            arcResult = await arc(dkimResult.arc, {
                resolver: plugin.resolver,
                minBitLength: plugin.cfg?.auth?.minBitLength
            });
            txn.notes.arcResult = arcResult;

            if (arcResult.info) {
                connection.authResults(arcResult.info);
            }
        } catch (err) {
            txn.notes.arcResult = { error: err };
            connection.logerror(plugin, err.message);
        }
    }

    // Step 4. DMARC
    let dmarcResult;
    const spfResult = txn.notes.spfResult;
    if (dkimResult?.headerFrom) {
        const passingDomains = (dkimResult.results || [])
            .filter(r => r.status.result === 'pass')
            .map(r => ({
                id: r.id,
                domain: r.signingDomain,
                aligned: r.status.aligned,
                underSized: r.status.underSized
            }));

        try {
            dmarcResult = await dmarc({
                resolver: plugin.resolver,
                headerFrom: dkimResult.headerFrom,
                spfDomains: [].concat((spfResult?.status?.result === 'pass' && spfResult?.domain) || []),
                dkimDomains: passingDomains,
                arcResult
            });
            txn.notes.dmarcResult = dmarcResult;

            if (dmarcResult.info) {
                connection.authResults(dmarcResult.info);
            }
        } catch (err) {
            txn.notes.dmarcResult = { error: err };
            connection.logerror(plugin, err.message);
        }
    }

    // Step 5. BIMI
    let bimiResult;
    if (dmarcResult) {
        try {
            bimiResult = await bimi({
                resolver: plugin.resolver,
                dmarc: dmarcResult,
                headers: dkimResult.headers,

                // require valid DKIM, ignore SPF
                bimiWithAlignedDkim: true
            });
            txn.notes.bimiResult = bimiResult;

            // Remove any existing BIMI headers that may have been present
            txn.removeHeader('bimi-location');
            txn.removeHeader('bimi-indicator');

            if (bimiResult.rr) {
                const bimiLocation = validateTagValueRecord(bimiResult.rr, 'bimi').sanitizedRecord;
                if (bimiLocation) {
                    txn.addHeader('BIMI-Location', libmime.foldLines(bimiLocation, 160));
                }
            }
        } catch (err) {
            txn.notes.bimiResult = { error: err };
            connection.logerror(plugin, err.message);
        }
    }

    const receivedChain = dkimResult?.headers?.parsed.filter(r => r.key === 'received').map(row => parseReceived(row.line));
    const receivedChainComment = []
        .concat(receivedChain || [])
        .slice(1)
        .reverse()
        .slice(0, 5)
        .map(entry => entry?.by?.comment)
        .filter(value => value)
        .join(', ');

    for (const result of dkimResult?.results || []) {
        if (result.info) {
            connection.authResults(result.info);
        }

        const signingHeaders = (result.signingHeaders?.keys || '')
            .toString()
            .split(':')
            .map(e => e.toLowerCase().trim());

        plugin.loggelf({
            shortMessage: '[DKIM] ' + result.status?.result,
            _queueId: queueId,
            _mailAction: 'dkim_verify',
            _dkimEnvelopeFrom: dkimResult?.envelopeFrom,
            _dkimHeaderFrom: dkimResult?.headerFrom && [].concat(dkimResult?.headerFrom).join(', '),
            _dkimInfo: result.info,
            _dkimStatus: result.status?.result,
            _dkimLengthLimited: result.canonBodyLengthLimited ? 'yes' : 'no',
            _dkimOverSized: result.status?.underSized,
            _dkimAligned: result.status?.aligned,
            _dkimSigningDomain: result.signingDomain,
            _dkimSelector: result.selector,
            _dkimAlgo: result.algo,
            _dkimModLen: result.modulusLength,
            _dkimCanonHeader: result.format?.split('/').shift(),
            _dkimCanonBody: result.format?.split('/').pop(),
            _dkimBodySizeSource: result.sourceBodyLength,
            _dkimBodySizeCanon: result.canonBodyLengthTotal,
            _dkimBodySizeLimit: result.canonBodyLengthLimited && result.canonBodyLengthLimit,
            _dkimCanonMimeStart: result.mimeStructureStart,
            _dkimSigningHeaders: signingHeaders.join(','),
            _dkimSigningHeadersContentType: signingHeaders.includes('content-type') ? 'yes' : 'no',
            _spfStatus: txn.notes.spfResult?.status?.result,
            _spfDomain: txn.notes.spfResult?.domain,
            _dmarcStatus: dmarcResult?.status?.result,
            _dmarcSpfAligned: dmarcResult?.alignment?.spf?.result,
            _bimiStatus: bimiResult?.status?.result,
            _bimiComment: bimiResult?.status?.comment,
            _bimiVmc: bimiResult?.status?.result === 'pass' && (bimiResult?.authority ? 'yes' : 'no'),
            _contentTypeCount: contentTypeHeaders.length,
            _contentTypeBoundary: contentTypeHeaders.length ? contentTypeHeaders.at(-1)?.params?.boundary?.substr(0, 20) : null,
            _receivedByComment: receivedChainComment
        });
    }

    // BIMI post-check (VMC validation)
    if (txn.notes?.bimiResult?.status?.result === 'pass') {
        const bimiResult = txn.notes.bimiResult;
        let bimiInfo = bimiResult.info || '';

        const bimiResolution = {
            shortMessage: `[BIMI] ${bimiResult.status?.header?.d}`,
            _queueId: queueId,
            _bimiDomain: bimiResult.status?.header?.d
        };

        try {
            const bimiData = await plugin.bimiHandler.getInfo(bimiResult);
            if (bimiData?._id) {
                txn.notes.bimi = bimiData?._id;

                bimiResolution._hasBimi = 'yes';
                bimiResolution._bimiCachedId = bimiData?._id.toString();
                bimiResolution._bimiType = bimiData?.type;
                bimiResolution._bimiUrl = bimiData?.url;
                bimiResolution._bimiSource = bimiData?.source;

                if (bimiData.vmc && bimiData.vmc.logoFile) {
                    const bimiIndicator = bimiData.vmc.logoFile;

                    let wrappedBimiIndicator = bimiIndicator.substring(0, 49); // first 49 chars
                    for (let i = 49; i < bimiIndicator.length; i += 64) {
                        // Wrap 64 chars per line
                        wrappedBimiIndicator += `\r\n ${bimiIndicator.substring(i, i + 64)}`;
                    }

                    txn.addHeader('BIMI-Indicator', wrappedBimiIndicator);
                }

                // BIMI has passed all required validations
                bimiInfo = bimiInfo.replace('policy.authority=none', 'policy.authority=pass');
            } else {
                bimiResolution._hasBimi = 'no';
            }
        } catch (err) {
            bimiInfo = bimiInfo.replace('policy.authority=none', 'policy.authority=fail');
            //connection.logerror(plugin, 'Failed to get BIMI logo: ' + err.stack);

            bimiResolution._failure = 'yes';
            bimiResolution._error = err.message;
            bimiResolution._err = err.code;

            bimiResolution._bimiSource = err.source;

            if (err.details && err.details.url) {
                bimiResolution._bimiUrl = err.details.url;
                delete err.details.url;
            }

            if (err.details) {
                bimiResolution._bimiData = JSON.stringify(err.details);
            }
        } finally {
            plugin.loggelf(bimiResolution);
        }

        // Add bimi auth results
        if (bimiInfo) {
            connection.authResults(bimiInfo);
        }
    }
}

const moduleApi = { hookDataPost, hookMail }
export default moduleApi
export { hookDataPost, hookMail }

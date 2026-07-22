const api = {}
import utilModule from 'node:util'
import notesModule from '@tarakamail/core/notes'
import utilsModule from '@tarakamail/core/utils'
import emailMessagemodule from '@tarakamail/core/message'

// An SMTP Transaction

const util = utilModule

const Notes = notesModule
const utils = utilsModule
const message = emailMessagemodule

class Transaction {
    constructor(uuid, cfg = {}) {
        this.uuid = uuid || utils.uuid()
        this.cfg = cfg
        this.mailFrom = null
        this.rcptTo = []
        this.headerLines = []
        this.dataLines = []
        this.attachmentStartHooks = []
        this.banner = null
        this.bodyFilters = []
        this.dataBytes = 0
        this.headerPos = 0
        this.foundHbSep = false
        this.body = null
        this.parseBody = false
        this.notes = new Notes()
        this.notes.skipPlugins = []
        this.header = new message.Header()
        this.messageStream = new message.stream(this.cfg, this.uuid, this.header.headerList)
        this.discardData = false
        this.resetting = false
        this.rcptCount = {
            accept: 0,
            tempfail: 0,
            reject: 0,
        }
        this.msgStatus = undefined
        this.dataPostStart = null
        this.dataPostDelay = 0
        this.encoding = 'utf8'
        this.mimePartCount = 0
    }

    ensureBody() {
        if (this.body) return

        this.body = new message.Body(this.header)
        this.body.on('mime_boundary', () => this.incrMimeCount())

        for (const hook of this.attachmentStartHooks) {
            this.body.on('attachment_start', hook)
        }

        if (this.banner) this.body.setBanner(this.banner)

        for (const o of this.bodyFilters) {
            this.body.addFilter((ct, enc, buf) => {
                if (!ct) return buf
                const ctLc = String(ct).toLowerCase().trim()
                const reMatch = util.types.isRegExp(o.ctMatch) && o.ctMatch.test(ctLc)
                const ctBegins = ctLc.indexOf(String(o.ctMatch).toLowerCase()) === 0
                if (reMatch || ctBegins) return o.filter(ct, enc, buf) || buf
                return buf
            })
        }
    }

    // Removes the CR of a CRLF newline at the end of the buffer.
    removeFinalCr(data) {
        if (data.length < 2) return data
        if (!Buffer.isBuffer(data)) data = Buffer.from(data)

        if (data[data.length - 2] === 0x0d && data[data.length - 1] === 0x0a) {
            data[data.length - 2] = 0x0a
            return data.slice(0, data.length - 1)
        }
        return data
    }

    // Duplicates any '.' chars at the beginning of a line (dot-stuffing) and
    // ensures all newlines are CRLF.
    addDotStuffingAndEnsureCrlfNewlines(data) {
        if (!data.length) return data
        if (!Buffer.isBuffer(data)) data = Buffer.from(data)

        // Make a new buffer big enough to hold two bytes for every one input
        // byte.  At most, we add one extra character per input byte, so this
        // is always big enough.  We allocate it "unsafe" (i.e. no memset) for
        // speed because we're about to fill it with data, and the remainder of
        // the space we don't fill will be sliced away before we return this.
        const output = Buffer.allocUnsafe(data.length * 2)
        let outputPos = 0

        let inputPos = 0
        let nextDot = data.indexOf(0x2e)
        let nextLf = data.indexOf(0x0a)
        while (nextDot !== -1 || nextLf !== -1) {
            const runEnd = nextDot !== -1 && (nextLf === -1 || nextDot < nextLf) ? nextDot : nextLf

            // Copy up to whichever comes first, '.' or '\n' (but don't
            // copy the '.' or '\n' itself).
            data.copy(output, outputPos, inputPos, runEnd)
            outputPos += runEnd - inputPos

            if (data[runEnd] === 0x2e && (runEnd === 0 || data[runEnd - 1] === 0x0a)) {
                // Replace /^\./ with '..'
                output[outputPos++] = 0x2e
            } else if (data[runEnd] === 0x0a && (runEnd === 0 || data[runEnd - 1] !== 0x0d)) {
                // Replace /\r?\n/ with '\r\n'
                output[outputPos++] = 0x0d
            }
            output[outputPos++] = data[runEnd]

            inputPos = runEnd + 1

            if (runEnd === nextDot) {
                nextDot = data.indexOf(0x2e, inputPos)
            } else {
                nextLf = data.indexOf(0x0a, inputPos)
            }
        }

        if (inputPos < data.length) {
            data.copy(output, outputPos, inputPos)
            outputPos += data.length - inputPos
        }

        return output.slice(0, outputPos)
    }

    addData(line) {
        if (typeof line === 'string') {
            // This shouldn't ever happen.
            line = Buffer.from(line, this.encoding)
        }
        // is this the end of headers line?
        if (this.headerPos === 0 && (line[0] === 0x0a || (line[0] === 0x0d && line[1] === 0x0a))) {
            this.header.parse(this.headerLines)
            this.headerPos = this.header.headerList ? this.header.headerList.length : -1
            this.foundHbSep = true
            if (this.parseBody) this.ensureBody()
        } else if (this.headerPos === 0) {
            // Build up headers
            if (this.headerLines.length < (this.cfg?.headers?.maxLines || 1000)) {
                if (line[0] === 0x2e) line = line.slice(1) // Strip leading '.'
                this.headerLines.push(line.toString(this.encoding).replace(/\r\n$/, '\n'))
            }
        } else if (this.parseBody) {
            this.ensureBody()
            let newLine = line
            if (newLine[0] === 0x2e) newLine = newLine.slice(1) // Strip leading "."

            line = this.addDotStuffingAndEnsureCrlfNewlines(this.body.parseMore(this.removeFinalCr(newLine)))

            if (!line.length) return // buffering for banners
        }

        if (!this.discardData) this.messageStream.addLine(line)
    }

    endData(cb) {
        if (!this.foundHbSep && this.headerLines.length) {
            // Headers not parsed yet - must be a busted email
            // Strategy: Find the first line that doesn't look like a header.
            // Treat anything before that as headers, anything after as body.
            let headerPos = 0
            for (let i = 0; i < this.headerLines.length; i++) {
                // Anything that doesn't match a header or continuation
                if (!/^(?:([^\s:]*):\s*([\s\S]*)$|[ \t])/.test(this.headerLines[i])) {
                    break
                }
                headerPos = i
            }
            const bodyLines = this.headerLines.splice(headerPos + 1)
            this.header.parse(this.headerLines)
            this.headerPos = this.header.headerList ? this.header.headerList.length : -1
            this.foundHbSep = true

            // We MUST add an empty line to the message_stream so that it knows
            // where the headers end. Otherwise it skips everything.
            if (!this.discardData) this.messageStream.addLine(Buffer.from('\r\n'))

            if (this.parseBody) {
                this.ensureBody()
                for (const bodyLine of bodyLines) {
                    this.body.parseMore(bodyLine)
                }
            }

            for (const bodyLine of bodyLines) {
                if (!this.discardData) this.messageStream.addLine(Buffer.from(`${bodyLine}\n`))
            }
        }
        if (this.headerPos && this.parseBody) {
            const line = this.addDotStuffingAndEnsureCrlfNewlines(this.body.parseEnd())
            if (line.length) {
                this.body.forceEnd()

                if (!this.discardData) this.messageStream.addLine(line)
            }
        }

        if (this.discardData) {
            cb()
        } else {
            this.messageStream.addLineEnd(cb)
        }
    }

    addHeader(key, value) {
        this.header.addEnd(key, value)
        if (this.foundHbSep) this.resetHeaders()
    }

    addLeadingHeader(key, value) {
        this.header.add(key, value)
        if (this.foundHbSep) this.resetHeaders()
    }

    resetHeaders() {
        this.headerPos = this.header.headerList ? this.header.headerList.length : -1
    }

    removeHeader(key) {
        this.header.remove(key)
        if (this.foundHbSep) this.resetHeaders()
    }

    attachmentHooks(start) {
        this.parseBody = true
        this.attachmentStartHooks.push(start)
    }

    setBanner(text, html) {
        // throw "transaction.set_banner is currently non-functional";
        this.parseBody = true
        if (!html) {
            html = text.replace(/\n/g, '<br/>\n')
        }
        this.banner = [text, html]
    }

    addBodyFilter(ctMatch, filter) {
        this.parseBody = true
        this.bodyFilters.push({ ctMatch, filter })
        if (this.body) {
            this.body.addFilter((ct, enc, buf) => {
                if (!ct) return buf
                const ctLc = String(ct).toLowerCase().trim()
                const reMatch = util.types.isRegExp(ctMatch) && ctMatch.test(ctLc)
                const ctBegins = ctLc.indexOf(String(ctMatch).toLowerCase()) === 0
                if (reMatch || ctBegins) return filter(ct, enc, buf) || buf
                return buf
            })
        }
    }

    incrMimeCount() {
        this.mimePartCount++
    }
}

api.Transaction = Transaction

api.createTransaction = (uuid, cfg) => {
    return new Transaction(uuid, cfg)
}

export default api
const exportedTransaction = api.Transaction
export { exportedTransaction as Transaction }
const exportedCreatetransaction = api.createTransaction
export { exportedCreatetransaction as createTransaction }

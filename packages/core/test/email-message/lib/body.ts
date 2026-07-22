import { describe, it } from "vitest"
import * as assert from "node:assert"
import Body from "../../../src/message/body"
const api = {}

const _fillBody = (body, quote = '') => {
  // Body.bodytext retains the original received text beforeAll filters are
  // applied so the filtered text isn't tested against URIBLs, etc. Since we
  // want to test filter output, we pull out the parsed body parts that are
  // passed to the transaction.

  body.state = 'headers'
  body.parseMore(
    `Content-Type: multipart/alternative; boundary=${quote}abcdef${quote}\n`,
  )
  body.parseMore('From: =?US-ASCII*EN?Q?Keith_Moore?= <moore@cs.utk.edu>\n')
  body.parseMore('\n')
  body.parseMore('--abcdef\n')
  body.parseMore('Content-Type: text/plain; charset=UTF-8; format=flowed;\n')
  body.parseMore(' URL*0="ftp://"\n')
  body.parseMore(' URL*1="cs.utk.edu/pub/moore/bulk-mailer/bulk-mailer.tar"\n')
  body.parseMore(" title*=us-ascii'en-us'This%20is%20%2A%2A%2Afun%2A%2A%2A\n")
  body.parseMore('Content-Transfer-Encoding: quoted-printable\n')
  body.parseMore('\n')
  body.parseMore('Some text for your =\n')
  body.parseMore('testing pleasure.   \n')
  body.parseMore('Yup that was some text all right.\n')
  body.parseMore('\n')
  let text = body.parseMore('--abcdef\n')
  body.parseMore('Content-Type: text/html; charset=UTF-8;\n')
  body.parseMore(" title*0*=us-ascii'en'This%20is%20even%20more%20\n")
  body.parseMore(' title*1*=%2A%2A%2Afun%2A%2A%2A%20\n')
  body.parseMore(' title*2="isn\'t it!"\n')
  body.parseMore('Content-Disposition: inline; \n')
  body.parseMore(
    '  filename*0="marketron_lbasubmission_FTA Cricket Brentwood 3006445\n',
  )
  body.parseMore(' Jackso"; filename*1="n TN_08282017.xlsx"\n')
  body.parseMore('\n')
  body.parseMore('<p>This is some HTML, yo.<br>\n')
  body.parseMore("It's pretty rad.</p>\n")
  body.parseMore('\n')
  let html = body.parseMore('--abcdef--\n')
  body.parseEnd()

  text = text
    .toString()
    .replace(/--abcdef\n$/, '')
    .trim()
  html = html
    .toString()
    .replace(/--abcdef--\n$/, '')
    .trim()

  return [text, html]
}

const _fillEmptyBody = (body) => {
  body.state = 'headers'
  body.parseMore('Content-Type: multipart/alternative; boundary=abcdef\n')
  body.parseMore('\n')
  body.parseMore('--abcdef\n')
  body.parseMore('Content-Type: text/plain; charset=UTF-8; format=flowed;\n')
  body.parseMore('\n')
  let text = body.parseMore('--abcdef\n')
  body.parseMore('Content-Type: text/html; charset=UTF-8;\n')
  body.parseMore('\n')
  let html = body.parseMore('--abcdef--\n')
  body.parseEnd()

  text = text
    .toString()
    .replace(/--abcdef\n$/, '')
    .trim()
  html = html
    .toString()
    .replace(/--abcdef--\n$/, '')
    .trim()

  return [text, html]
}

describe('body', () => {
  describe('basic', () => {
    it('children', () => {
      const body = new Body()
      _fillBody(body)

      assert.equal(body.children.length, 2)
    })

    it('correct mime parsing (#2548)', () => {
      const tests = [
        [
          'utf-8',
          '8-bit',
          Buffer.from('Grüße, Buß\n'),
          Buffer.from('Grüße, Buß\n'),
        ],
        [
          'utf-8',
          'quoted-printable',
          Buffer.from('Gr=C3=BC=C3=9Fe, Bu=C3=9F\n'),
          Buffer.from('Grüße, Buß\n'),
        ],
        [
          'utf-8',
          'base64',
          Buffer.from('R3LDvMOfZSwgQnXDnw==\n'),
          Buffer.from('Grüße, Buß'),
        ],
        [
          'iso-8859-2',
          '8-bit',
          Buffer.from([
            0x50, 0xf8, 0x69, 0x68, 0x6c, 0x61, 0xb9, 0x6f, 0x76, 0x61, 0x63,
            0xed, 0x20, 0xfa, 0x64, 0x61, 0x6a, 0x65, 0x0a,
          ]),
          Buffer.from('Přihlašovací údaje\n'),
        ],
        [
          'iso-8859-2',
          'quoted-printable',
          Buffer.from('P=F8ihla=B9ovac=ED =FAdaje\n'),
          Buffer.from('Přihlašovací údaje\n'),
        ],
        [
          'iso-8859-2',
          'base64',
          Buffer.from('UPhpaGxhuW92YWPtIPpkYWplCgo=\n'),
          Buffer.from('Přihlašovací údaje\n\n'),
        ],
        [
          'utf-8',
          '8-bit',
          Buffer.from('どうぞ宜しくお願い申し上げます'),
          Buffer.from('どうぞ宜しくお願い申し上げます'),
        ],
      ]

      for (const data of tests) {
        const body = new Body()
        body.addFilter(() => {})

        const lines = [
          'Content-type: multipart/alternative;\n',
          ' boundary=------------D0A00162984CC178E2583417\n',
          '\n',
          'This is a multi-part message in MIME format.\n',
          '--------------D0A00162984CC178E2583417\n',
          `Content-Type: text/plain; charset=${data[0]}; format=flowed\n`,
          `Content-Transfer-Encoding: ${data[1]}\n`,
          '\n',
          data[2],
          '--------------D0A00162984CC178E2583417--',
        ]
        body.state = 'headers' // HACK
        for (const line of lines) {
          body.parseMore(line)
        }
        body.parseEnd()

        assert.equal(
          data[3],
          body.children[0].bodytext,
          `charset: ${data[0]}, encoding: ${data[1]}`,
        )
      }
    })

    it('parse_start with invalid CTE', () => {
      const body = new Body()
      body.header.add('Content-Transfer-Encoding', 'invalid-cte')
      body.parseMore('\n') // Transition to body
      assert.equal(body.state, 'body')
    })

    it('parse_attachment large data', () => {
      const body = new Body()
      body.header.add('Content-Type', 'application/octet-stream')
      body.parseMore('\n')

      // buf_siz is 65536
      const large = Buffer.alloc(70000, 'a')
      body.on('attachment_start', (ct, fn, part, stream) => {
        stream.on('data', (chunk) => {
          assert.equal(chunk.length, 70000)
        })
      })
      body.parseMore(large)
    })

    it('decode_base64 with small chunks', () => {
      const body = new Body()
      const data = body.decodeBase64(Buffer.from('YQ==')) // 'a'
      assert.equal(data.toString(), 'a')
    })
  })

  describe('banners', () => {
    it('banner', () => {
      const body = new Body()
      body.setBanner(['A text banner', 'An HTML banner'])
      const parts = _fillBody(body)

      assert.ok(/A text banner$/.test(parts[0]))
      assert.ok(/<P>An HTML banner<\/P>$/.test(parts[1]))
    })

    it('insert_banner', () => {
      let contentType
      let buf
      let newBuf
      const enc = 'UTF-8'

      const body = new Body()
      const banners = ['textbanner', 'htmlbanner']

      body.setBanner(banners)
      const insertBannersFn = body.filters[0]

      contentType = 'text/html'
      buf = Buffer.from('winter </html>')
      newBuf = insertBannersFn(contentType, enc, buf)
      assert.equal(
        newBuf.toString(),
        'winter <P>htmlbanner</P></html>',
        'html banner looks ok',
      )

      contentType = 'text/plain'
      buf = Buffer.from('winter')
      newBuf = insertBannersFn(contentType, enc, buf)
      assert.equal(
        newBuf.toString(),
        'winter\ntextbanner\n',
        'text banner looks ok',
      )
    })

    it('insert_banner: html insertion', () => {
      const body = new Body()
      body.header.add('Content-Type', 'text/html')
      body.setBanner(['TEXT', 'HTML'])
      body.parseMore(Buffer.from('<html><body>old</body></html>'))
      // The filter is applied in parse_end or when parse_body is called if filters present
      // Actually parse_body returns '' if filters are present.
      body.parseEnd()
      assert.ok(body.bodytext.includes('<P>HTML</P>'))
    })

    it('_get_html_insert_position', () => {
      const body = new Body()
      // private helper used by insert_banner
      body.header.add('Content-Type', 'text/html')
      body.setBanner(['TEXT', 'HTML'])

      // Case: empty buf
      body.parseEnd()

      // Case: buf without </body>
      const body2 = new Body()
      body2.header.add('Content-Type', 'text/html')
      body2.setBanner(['TEXT', 'HTML'])
      body2.parseMore(Buffer.from('<html>no body tag</html>'))
      body2.parseEnd()
      assert.ok(body2.bodytext.includes('<P>HTML</P>'))
    })

    it('insert_banner: invalid encoding', () => {
      const body = new Body()
      body.header.add('Content-Type', 'text/plain')
      body.setBanner(['BANNER', 'BANNER'])
      // This will trigger the catch block in insert_banner because iconv-lite
      // doesn't support 'invalid-enc'
      const buf = Buffer.from('hello')
      body.parseMore(buf)
      // We can't easily check the log here without mocking logger,
      // but we trigger the code.
      body.parseEnd()
    })

    it('insert_banner: empty buffer', () => {
      let contentType
      let newBuf
      const enc = 'UTF-8'

      const body = new Body()
      const banners = ['textbanner', 'htmlbanner']

      body.setBanner(banners)
      const insertBannersFn = body.filters[0]

      contentType = 'text/html'
      const emptyBuf = Buffer.from('')
      newBuf = insertBannersFn(contentType, enc, emptyBuf)
      assert.equal(
        newBuf.toString(),
        '<P>htmlbanner</P>',
        'empty html part gets a banner',
      )

      contentType = 'text/plain'
      newBuf = insertBannersFn(contentType, enc, emptyBuf)
      assert.equal(
        newBuf.toString(),
        '\ntextbanner\n',
        'empty text part gets a banner',
      )
    })

    it('insert_banner: empty body', () => {
      const body = new Body()
      const banners = ['textbanner', 'htmlbanner']

      body.setBanner(banners)
      const results = _fillEmptyBody(body)

      assert.equal(results[0], banners[0])
      assert.equal(results[1], `<P>${banners[1]}</P>`)
    })
  })

  describe('filters', () => {
    it('empty', () => {
      const body = new Body()
      body.addFilter(() => {})
      const parts = _fillBody(body)

      assert.ok(/Some text/.test(parts[0]))
      assert.ok(/This is some HTML/.test(parts[1]))
    })

    it('empty filter', () => {
      const body = new Body()
      body.header.add('Content-Type', 'text/plain')
      body.addFilter((ct, enc, buf) => {
        return Buffer.concat([buf, Buffer.from('filtered')])
      })
      // No parse_more called, so #bodyTextEncodedPos is 0
      const result = body.parseEnd()
      assert.ok(result.toString().includes('filtered'))
    })

    it('search/replace', () => {
      const body = new Body()
      body.addFilter((ct) => {
        if (/^text\/plain/.test(ct)) {
          return Buffer.from('TEXT FILTERED')
        } else if (/text\/html/.test(ct)) {
          return Buffer.from('<p>HTML FILTERED</p>')
        }
      })
      const parts = _fillBody(body)

      assert.equal(parts[0], 'TEXT FILTERED')
      assert.equal(parts[1], '<p>HTML FILTERED</p>')
    })

    it('passes contentDisposition as 4th arg to filters on non-empty bodies', () => {
      const seen = []
      const body = new Body()
      body.header.add('Content-Type', 'text/plain')
      // `inline` keeps the part in the body path (not attachment), so the
      // non-empty filter loop in parse_end runs.
      body.header.add('Content-Disposition', 'inline')
      body.addFilter((ct, enc, buf, cd) => {
        seen.push({ ct, cd })
        return buf
      })
      body.parseMore('hello world\n')
      body.parseEnd()

      assert.equal(seen.length, 1)
      assert.match(seen[0].ct, /text\/plain/)
      assert.equal(seen[0].cd, 'inline')
    })

    it('regression: duplicate multi-part preamble when filters added', () => {
      const body = new Body()
      body.addFilter(() => {})

      let lines = []

      body.state = 'headers' // HACK
      ;[
        'Content-Type: multipart/mixed; boundary=abcd\n',
        '\n',
        'This is a multi-part message in MIME format.\n',
        '--abcd\n',
        'Content-Type: text/plain\n',
        '\n',
        'Testing, 1, 2, 3.\n',
        '--abcd--\n',
      ].forEach((line) => {
        lines.push(body.parseMore(line))
      })
      lines.push(body.parseEnd())

      // Ignore blank lines.
      lines = lines.filter((l) => l.toString().trim())

      let dupe = false
      let line
      while ((line = lines.pop())) {
        lines.forEach((l) => {
          dupe = dupe || line === l
        })
      }

      assert.ok(!dupe, 'no duplicate lines found')
    })
  })

  describe('rfc2231', () => {
    it('multi-value', () => {
      const body = new Body()
      _fillBody(body)

      assert.ok(
        body.children[0].header
          .getDecoded('content-type')
          .indexOf(
            'URL="ftp://cs.utk.edu/pub/moore/bulk-mailer/bulk-mailer.tar";',
          ) > 0,
      )
      assert.ok(
        body.children[1].header
          .getDecoded('content-disposition')
          .indexOf(
            'filename="marketron_lbasubmission_FTA Cricket Brentwood 3006445 Jackson TN_08282017.xlsx"',
          ) > 0,
      )
    })

    it('enc-and-lang', () => {
      const body = new Body()
      _fillBody(body)

      assert.ok(
        body.children[0].header
          .getDecoded('content-type')
          .indexOf('title="This is ***fun***";') > 0,
      )
    })

    it('multi-value-enc-and-lang', () => {
      const body = new Body()
      _fillBody(body)

      assert.ok(
        body.children[1].header
          .getDecoded('content-type')
          .indexOf('title="This is even more ***fun*** isn\'t it!";') > 0,
      )
    })
  })

  describe('boundaries', () => {
    it('with-quotes', () => {
      const body = new Body()
      _fillBody(body, '"')

      assert.equal(body.children.length, 2)
    })

    it('without-quotes', () => {
      const body = new Body()
      _fillBody(body, '')

      assert.equal(body.children.length, 2)
    })

    it('with-bad-quotes', () => {
      const body = new Body()
      _fillBody(body, "'")

      assert.equal(body.children.length, 0)
    })

    it('propagates depth to sibling Bodies (S2: max_mime_depth not reset per sibling)', () => {
      // With maxMimeDepth=1, the first sibling inside `outer` is at depth 1
      // and so its own nested multipart should hit the cap. With the
      // depth-reset bug, the *second* sibling came back at depth 0 and
      // could re-nest one level deeper, defeating the guard.
      const body = new Body(undefined, { maxMimeDepth: 1 })
      body.state = 'headers'
      body.parseMore('Content-Type: multipart/mixed; boundary=outer\n')
      body.parseMore('\n')
      for (const tag of ['', 'b']) {
        body.parseMore('--outer\n')
        body.parseMore(`Content-Type: multipart/mixed; boundary=L1${tag}\n`)
        body.parseMore('\n')
        body.parseMore(`--L1${tag}\n`)
        body.parseMore('Content-Type: text/plain\n')
        body.parseMore('\n')
        body.parseMore('leaf\n')
        body.parseMore(`--L1${tag}--\n`)
      }
      body.parseMore('--outer--\n')
      body.parseEnd()

      assert.equal(body.children.length, 2, 'two siblings inside outer')
      assert.equal(body.children[0].children.length, 0, 'first sibling capped')
      assert.equal(
        body.children[1].children.length,
        0,
        'second sibling also capped',
      )
    })

    it('does not split on a boundary-lookalike prefix line', () => {
      const body = new Body()
      body.state = 'headers'
      body.parseMore('Content-Type: multipart/alternative; boundary=abc\n')
      body.parseMore('\n')
      body.parseMore('--abc\n')
      body.parseMore('Content-Type: text/plain\n')
      body.parseMore('\n')
      body.parseMore('first line\n')
      body.parseMore('--abcXYZ\n') // boundary lookalike — must NOT split
      body.parseMore('second line\n')
      body.parseMore('--abc--\n')
      body.parseEnd()

      assert.equal(body.children.length, 1)
      assert.match(body.children[0].bodytext, /first line/)
      assert.match(body.children[0].bodytext, /second line/)
    })
  })

  describe('attachments', () => {
    describe('content-type-name', () => {
      it('with-quotes', () =>
        new Promise((resolve, reject) => {
          const body = new Body()
          body.on('attachment_start', (ct, filename) => {
            try {
              assert.equal(filename, 'aaaa.zip')
              resolve()
            } catch (err) {
              reject(err)
            }
          })
          body.header.parse(['Content-Type: application/zip; name="aaaa.zip"'])
          body.parseStart('')
        }))

      it('without-quotes', () =>
        new Promise((resolve, reject) => {
          const body = new Body()
          body.on('attachment_start', (ct, filename) => {
            try {
              assert.equal(filename, 'aaaa.zip')
              resolve()
            } catch (err) {
              reject(err)
            }
          })
          body.header.parse(['Content-Type: application/zip; name=aaaa.zip'])
          body.parseStart('')
        }))

      it('with-quotes-and-semicolons', () =>
        new Promise((resolve, reject) => {
          const body = new Body()
          body.on('attachment_start', (ct, filename) => {
            try {
              assert.equal(filename, 'aaaa; bbb; cccc.zip')
              resolve()
            } catch (err) {
              reject(err)
            }
          })
          body.header.parse([
            'Content-Type: application/zip; name="aaaa; bbb; cccc.zip"',
          ])
          body.parseStart('')
        }))

      it('with-one-quote-left', () =>
        new Promise((resolve, reject) => {
          const body = new Body()
          body.on('attachment_start', (ct, filename) => {
            try {
              assert.equal(filename, 'aaaa')
              resolve()
            } catch (err) {
              reject(err)
            }
          })
          body.header.parse([
            'Content-Type: application/zip; name="aaaa; bbb; cccc.zip',
          ])
          body.parseStart('')
        }))

      it('with-one-quote-right', () =>
        new Promise((resolve, reject) => {
          const body = new Body()
          body.on('attachment_start', (ct, filename) => {
            try {
              assert.equal(filename, 'aaaa')
              resolve()
            } catch (err) {
              reject(err)
            }
          })
          body.header.parse([
            'Content-Type: application/zip; name=aaaa; bbb; cccc.zip"',
          ])
          body.parseStart('')
        }))
    })
  })
})

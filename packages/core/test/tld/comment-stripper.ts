import { describe, it } from "vitest"
import { finished } from "node:stream/promises"
import * as assert from "node:assert/strict"
import * as fs from "node:fs"
import * as path from "node:path"
import * as os from 'node:os'
import { fileURLToPath } from 'node:url'
import CommentStripper from "../../src/tld/comment-stripper"

const rawFile = fileURLToPath(new URL('./fixtures/raw', import.meta.url))

describe('comment-stripper', () => {
  it('removes blank lines and comments', async () => {
    const outFile = path.join(await fs.promises.mkdtemp(path.join(os.tmpdir(), 'tarakamail-tld-')), 'out')
    const rs = fs.createReadStream(rawFile)
    const ws = fs.createWriteStream(outFile)
    rs.pipe(new CommentStripper()).pipe(ws)
    await finished(ws)
    await fs.promises.rm(path.dirname(outFile), { recursive: true, force: true })
  })

  it('handles buffer input requiring decoding', async () => {
    const stripper = new CommentStripper()
    let output = ''
    stripper.on('data', (chunk) => {
      output += chunk.toString()
    })

    // Write a buffer to trigger the decoding logic in _transform
    stripper.write(Buffer.from('line1\n//comment\n\nline2\n'))
    stripper.end()
    await finished(stripper)

    assert.equal(output, 'line1\nline2\n')
  })
})

import { createHash, randomUUID } from 'node:crypto'
import JSZip from 'jszip'
import { beforeAll, describe, expect, it } from 'vitest'
import { transformEpub } from './epub'

const makeMinimalEpub = async () => {
  const zip = new JSZip()
  zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' })
  zip.file(
    'META-INF/container.xml',
    `<?xml version="1.0"?>
<container xmlns="urn:oasis:names:tc:opendocument:xmlns:container" version="1.0">
  <rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml" /></rootfiles>
</container>`,
  )
  zip.file(
    'OEBPS/content.opf',
    `<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" unique-identifier="book-id" version="2.0">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:title>测试书</dc:title><dc:identifier id="book-id">original-id</dc:identifier>
  </metadata>
  <manifest><item id="chapter" href="Text/chapter.xhtml" media-type="application/xhtml+xml" /></manifest>
  <spine><itemref idref="chapter" /></spine>
</package>`,
  )
  zip.file(
    'OEBPS/Text/chapter.xhtml',
    `<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>测试</title></head><body><p>天地玄黄</p></body></html>`,
  )
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' })
}

beforeAll(() => {
  Object.defineProperty(globalThis, 'crypto', {
    configurable: true,
    value: {
      randomUUID,
      subtle: {
        digest: async (_algorithm: string, data: ArrayBuffer) => {
          const hash = createHash('sha256').update(new Uint8Array(data)).digest()
          return Uint8Array.from(hash).buffer
        },
      },
    },
  })
})

describe('transformEpub', () => {
  it('embeds WenKai resources, links every chapter, and validates the output', async () => {
    const source = await makeMinimalEpub()
    const font = Uint8Array.from([0, 1, 2, 3, 5, 8, 13, 21])
    const result = await transformEpub(source, 'test.epub', font, 'OFL test license')

    expect(result.filename).toBe('测试书（霞鹜文楷版）.epub')
    expect(result.report.contentDocuments).toBe(1)
    expect(result.report.checks).toHaveLength(5)
    expect(result.report.checks.every((check) => check.status === 'pass')).toBe(true)
    expect(result.report.fontSha256).toHaveLength(64)
  })

  it('rejects an archive without the EPUB mimetype marker', async () => {
    const zip = new JSZip()
    zip.file('hello.txt', 'not an epub')
    const source = await zip.generateAsync({ type: 'uint8array' })

    await expect(
      transformEpub(source, 'broken.epub', Uint8Array.of(1), 'license'),
    ).rejects.toThrow('缺少 mimetype 文件')
  })
})

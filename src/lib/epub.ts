import { DOMParser, XMLSerializer } from '@xmldom/xmldom'
import JSZip, { type JSZipObject } from 'jszip'
import type { ConversionResult, ValidationCheck, WorkerProgress } from './types'

const EPUB_MIMETYPE = 'application/epub+zip'
const DC_NAMESPACE = 'http://purl.org/dc/elements/1.1/'
const DCTERMS_NAMESPACE = 'http://purl.org/dc/terms/'
const APPLE_PREFIX = 'ibooks: http://vocabulary.itunes.apple.com/rdf/ibooks/vocabulary-extensions-1.0'

export class EpubError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'EpubError'
  }
}

const emit = (
  callback: ((progress: WorkerProgress) => void) | undefined,
  percent: number,
  stage: string,
  detail: string,
) => callback?.({ percent, stage, detail })

const getElements = (root: Document | Element, localName: string) =>
  Array.from(root.getElementsByTagNameNS('*', localName))

const parseXml = (source: string, label: string) => {
  const document = new DOMParser().parseFromString(source, 'application/xml')
  if (document.getElementsByTagName('parsererror').length > 0) {
    throw new EpubError(`${label} 不是有效的 XML 文件`)
  }
  return document
}

const normalisePath = (value: string) => {
  const segments: string[] = []
  value
    .replaceAll('\\', '/')
    .split('/')
    .forEach((segment) => {
      if (!segment || segment === '.') return
      if (segment === '..') segments.pop()
      else segments.push(segment)
    })
  return segments.join('/')
}

const directoryName = (value: string) => {
  const path = normalisePath(value)
  const slash = path.lastIndexOf('/')
  return slash === -1 ? '' : path.slice(0, slash)
}

const joinPath = (...parts: string[]) => normalisePath(parts.filter(Boolean).join('/'))

const decodeHref = (href: string) => {
  const pathOnly = href.split('#')[0].split('?')[0]
  try {
    return decodeURIComponent(pathOnly)
  } catch {
    return pathOnly
  }
}

const resolveHref = (baseFile: string, href: string) =>
  joinPath(directoryName(baseFile), decodeHref(href))

const relativePath = (fromFile: string, target: string) => {
  const from = directoryName(fromFile).split('/').filter(Boolean)
  const to = normalisePath(target).split('/').filter(Boolean)
  let shared = 0
  while (shared < from.length && shared < to.length && from[shared] === to[shared]) shared += 1
  return [...Array(from.length - shared).fill('..'), ...to.slice(shared)].join('/') || '.'
}

const availablePath = (zip: JSZip, desired: string) => {
  if (!zip.file(desired)) return desired
  const dot = desired.lastIndexOf('.')
  const stem = dot === -1 ? desired : desired.slice(0, dot)
  const extension = dot === -1 ? '' : desired.slice(dot)
  let index = 2
  while (zip.file(`${stem}-${index}${extension}`)) index += 1
  return `${stem}-${index}${extension}`
}

const uniqueId = (document: Document, desired: string) => {
  let value = desired
  let index = 2
  const hasId = (id: string) =>
    Array.from(document.getElementsByTagName('*')).some((element) => element.getAttribute('id') === id)
  while (hasId(value)) {
    value = `${desired}-${index}`
    index += 1
  }
  return value
}

const serialiseXml = (document: Document, original: string) => {
  const serialised = new XMLSerializer().serializeToString(document)
  if (/^\s*<\?xml/i.test(serialised) || !/^\s*<\?xml/i.test(original)) return serialised
  return `<?xml version="1.0" encoding="utf-8"?>\n${serialised}`
}

const escapeAttribute = (value: string) =>
  value.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;')

const injectStylesheet = (source: string, href: string, label: string) => {
  if (source.includes(href)) return source
  const link = `<link href="${escapeAttribute(href)}" rel="stylesheet" type="text/css" />`
  if (/<\/head\s*>/i.test(source)) return source.replace(/<\/head\s*>/i, `  ${link}\n</head>`)
  throw new EpubError(`${label} 缺少 head，无法安全写入字体样式`)
}

const sha256 = async (bytes: Uint8Array) => {
  const copy = Uint8Array.from(bytes)
  const digest = await crypto.subtle.digest('SHA-256', copy.buffer)
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

const verifyMimetypeHeader = (archive: Uint8Array) => {
  if (archive.length < 50) return false
  const view = new DataView(archive.buffer, archive.byteOffset, archive.byteLength)
  const signature = view.getUint32(0, true)
  const method = view.getUint16(8, true)
  const filenameLength = view.getUint16(26, true)
  const filename = new TextDecoder().decode(archive.slice(30, 30 + filenameLength))
  return signature === 0x04034b50 && method === 0 && filename === 'mimetype'
}

const createAppleDisplayOptions = () => `<?xml version="1.0" encoding="UTF-8"?>
<display_options>
  <platform name="*">
    <option name="specified-fonts">true</option>
  </platform>
</display_options>
`

const createFontCss = (fontHref: string) => `/* Embedded by 霞鹜排印所 · EPUB WenKai Studio */
@font-face {
  font-family: "LXGW WenKai Embedded";
  src: url("${fontHref}") format("truetype");
  font-style: normal;
  font-weight: 100 900;
}

html,
body,
body *,
svg text {
  font-family: "LXGW WenKai Embedded", "LXGW WenKai", serif !important;
}
`

const safeFilename = (title: string, fallback: string) => {
  const base = title.trim() || fallback.replace(/\.epub$/i, '')
  const cleaned = base.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '').replace(/\s+/g, ' ').trim()
  const withEdition = cleaned.includes('霞鹜文楷') ? cleaned : `${cleaned}（霞鹜文楷版）`
  return `${withEdition || '霞鹜文楷电子书'}.epub`
}

interface ManifestResource {
  element: Element
  id: string
  href: string
  mediaType: string
  path: string
}

const collectManifest = (document: Document, opfPath: string): ManifestResource[] =>
  getElements(document, 'item').map((element) => ({
    element,
    id: element.getAttribute('id') ?? '',
    href: element.getAttribute('href') ?? '',
    mediaType: element.getAttribute('media-type') ?? '',
    path: resolveHref(opfPath, element.getAttribute('href') ?? ''),
  }))

const addManifestItem = (
  document: Document,
  manifest: Element,
  opfPath: string,
  path: string,
  desiredId: string,
  mediaType: string,
) => {
  const element = document.createElementNS(document.documentElement.namespaceURI, 'item')
  element.setAttribute('id', uniqueId(document, desiredId))
  element.setAttribute('href', relativePath(opfPath, path))
  element.setAttribute('media-type', mediaType)
  manifest.appendChild(element)
}

const updateBookIdentity = (document: Document) => {
  const root = document.documentElement
  const metadata = getElements(document, 'metadata')[0]
  if (!metadata) throw new EpubError('OPF 缺少 metadata 元数据')

  const title = getElements(metadata, 'title')[0]
  const originalTitle = title?.textContent?.trim() || '未命名电子书'
  if (title && !originalTitle.includes('霞鹜文楷')) title.textContent = `${originalTitle}（霞鹜文楷版）`

  const identifierId = uniqueId(document, 'lxgw-wenkai-id')
  const identifier = document.createElementNS(DC_NAMESPACE, 'dc:identifier')
  identifier.setAttribute('id', identifierId)
  identifier.textContent = `urn:uuid:${crypto.randomUUID()}`
  metadata.appendChild(identifier)
  root.setAttribute('unique-identifier', identifierId)

  return originalTitle
}

const configureAppleFonts = (document: Document, version: string) => {
  if (!version.startsWith('3')) return
  const root = document.documentElement
  const metadata = getElements(document, 'metadata')[0]
  if (!metadata) return

  const prefix = root.getAttribute('prefix') ?? ''
  if (!/(^|\s)ibooks:/.test(prefix)) root.setAttribute('prefix', `${prefix} ${APPLE_PREFIX}`.trim())

  const existing = getElements(metadata, 'meta').find(
    (element) => element.getAttribute('property') === 'ibooks:specified-fonts',
  )
  if (existing) existing.textContent = 'true'
  else {
    const meta = document.createElementNS(root.namespaceURI, 'meta')
    meta.setAttribute('property', 'ibooks:specified-fonts')
    meta.textContent = 'true'
    metadata.appendChild(meta)
  }

  const modified = getElements(metadata, 'meta').find(
    (element) => element.getAttribute('property') === 'dcterms:modified',
  )
  const timestamp = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z')
  if (modified) modified.textContent = timestamp
  else {
    const meta = document.createElementNS(root.namespaceURI, 'meta')
    meta.setAttribute('property', 'dcterms:modified')
    meta.setAttributeNS('http://www.w3.org/2000/xmlns/', 'xmlns:dcterms', DCTERMS_NAMESPACE)
    meta.textContent = timestamp
    metadata.appendChild(meta)
  }
}

const readRequiredText = async (file: JSZipObject | null, label: string) => {
  if (!file) throw new EpubError(`缺少 ${label}`)
  return file.async('string')
}

export async function transformEpub(
  input: Blob | ArrayBuffer | Uint8Array,
  originalFilename: string,
  fontBytes: Uint8Array,
  licenseText: string,
  onProgress?: (progress: WorkerProgress) => void,
): Promise<ConversionResult> {
  emit(onProgress, 4, '读取书籍', '正在展开 EPUB 容器')
  let source: JSZip
  try {
    source = await JSZip.loadAsync(input)
  } catch {
    throw new EpubError('文件不是可读取的 EPUB/ZIP 容器')
  }

  const mimetype = await readRequiredText(source.file('mimetype'), 'mimetype 文件')
  if (mimetype.trim() !== EPUB_MIMETYPE) throw new EpubError('mimetype 不符合 EPUB 标准')

  emit(onProgress, 14, '解析目录', '定位内容清单与阅读顺序')
  const containerSource = await readRequiredText(source.file('META-INF/container.xml'), 'META-INF/container.xml')
  const container = parseXml(containerSource, 'container.xml')
  const rootfile = getElements(container, 'rootfile')[0]
  const opfPath = normalisePath(rootfile?.getAttribute('full-path') ?? '')
  if (!opfPath) throw new EpubError('container.xml 没有指定 OPF 清单')

  const opfSource = await readRequiredText(source.file(opfPath), opfPath)
  const opf = parseXml(opfSource, 'OPF 清单')
  const version = opf.documentElement.getAttribute('version') || '未知'
  const manifestElement = getElements(opf, 'manifest')[0]
  if (!manifestElement) throw new EpubError('OPF 缺少 manifest 资源清单')
  const originalManifest = collectManifest(opf, opfPath)
  const missingOriginal = originalManifest.filter((resource) => !source.file(resource.path))
  if (missingOriginal.length) throw new EpubError(`原书清单引用了不存在的文件：${missingOriginal[0].href}`)

  const byId = new Map(originalManifest.map((resource) => [resource.id, resource]))
  const unresolvedSpine = getElements(opf, 'itemref').filter(
    (itemref) => !byId.has(itemref.getAttribute('idref') ?? ''),
  )
  if (unresolvedSpine.length) throw new EpubError('OPF 阅读顺序包含无效的 idref')

  const contentDocuments = originalManifest.filter(
    (resource) => resource.mediaType === 'application/xhtml+xml',
  )
  if (!contentDocuments.length) throw new EpubError('没有找到可注入样式的 XHTML 内容')

  const originalFonts = originalManifest.filter(
    (resource) => /font|opentype|truetype/i.test(resource.mediaType) || /\.(?:otf|ttf|woff2?)$/i.test(resource.href),
  )

  emit(onProgress, 25, '准备字体', '载入霞鹜文楷并创建独立书籍副本')
  const opfDirectory = directoryName(opfPath)
  const fontPath = availablePath(source, joinPath(opfDirectory, 'Fonts/LXGWWenKai-Regular.ttf'))
  const licensePath = availablePath(source, joinPath(opfDirectory, 'Fonts/OFL.txt'))
  const cssPath = availablePath(source, joinPath(opfDirectory, 'Styles/lxgw-wenkai.css'))
  const appleOptionsPath = 'META-INF/com.apple.ibooks.display-options.xml'
  const title = updateBookIdentity(opf)
  configureAppleFonts(opf, version)

  addManifestItem(
    opf,
    manifestElement,
    opfPath,
    fontPath,
    'lxgw-wenkai-font',
    version.startsWith('2') ? 'application/x-font-ttf' : 'font/ttf',
  )
  addManifestItem(opf, manifestElement, opfPath, cssPath, 'lxgw-wenkai-css', 'text/css')
  addManifestItem(opf, manifestElement, opfPath, licensePath, 'lxgw-wenkai-license', 'text/plain')

  emit(onProgress, 35, '替换样式', `向 ${contentDocuments.length} 个内容文档注入字体规则`)
  const updates = new Map<string, string | Uint8Array>([
    [opfPath, serialiseXml(opf, opfSource)],
    [fontPath, fontBytes],
    [licensePath, licenseText],
    [cssPath, createFontCss(relativePath(cssPath, fontPath))],
    [appleOptionsPath, createAppleDisplayOptions()],
  ])

  for (let index = 0; index < contentDocuments.length; index += 1) {
    const resource = contentDocuments[index]
    const sourceText = await readRequiredText(source.file(resource.path), resource.href)
    updates.set(resource.path, injectStylesheet(sourceText, relativePath(resource.path, cssPath), resource.href))
    if (index % 40 === 0) {
      emit(
        onProgress,
        35 + Math.round((index / contentDocuments.length) * 25),
        '替换样式',
        `已处理 ${index + 1} / ${contentDocuments.length} 个章节`,
      )
    }
  }

  emit(onProgress, 61, '重新封装', '保持 mimetype 为首个未压缩条目')
  const output = new JSZip()
  output.file('mimetype', EPUB_MIMETYPE, { compression: 'STORE' })

  for (const [path, entry] of Object.entries(source.files)) {
    if (entry.dir || path === 'mimetype' || updates.has(path)) continue
    output.file(path, await entry.async('uint8array'))
  }
  for (const [path, value] of updates) output.file(path, value)

  const archive = await output.generateAsync(
    {
      type: 'uint8array',
      mimeType: EPUB_MIMETYPE,
      compression: 'DEFLATE',
      compressionOptions: { level: 6 },
      platform: 'UNIX',
    },
    (metadata) => {
      emit(
        onProgress,
        62 + Math.round(metadata.percent * 0.22),
        '重新封装',
        metadata.currentFile ? `正在压缩 ${metadata.currentFile}` : '正在整理压缩数据',
      )
    },
  )

  emit(onProgress, 86, '二次校验', '重新打开成品并核对资源完整性')
  const verified = await JSZip.loadAsync(archive)
  const verifiedMimetype = await readRequiredText(verified.file('mimetype'), '成品 mimetype')
  if (verifiedMimetype !== EPUB_MIMETYPE || !verifyMimetypeHeader(archive)) {
    throw new EpubError('成品的 mimetype 条目顺序或压缩方式不符合规范')
  }

  const verifiedOpfSource = await readRequiredText(verified.file(opfPath), '成品 OPF')
  const verifiedOpf = parseXml(verifiedOpfSource, '成品 OPF')
  const verifiedManifest = collectManifest(verifiedOpf, opfPath)
  const missingOutput = verifiedManifest.filter((resource) => !verified.file(resource.path))
  if (missingOutput.length) throw new EpubError(`成品缺少清单资源：${missingOutput[0].href}`)

  let linkedDocuments = 0
  for (const resource of contentDocuments) {
    const content = await readRequiredText(verified.file(resource.path), resource.href)
    if (content.includes(relativePath(resource.path, cssPath))) linkedDocuments += 1
  }
  if (linkedDocuments !== contentDocuments.length) throw new EpubError('部分内容文档没有正确链接字体样式')

  const embeddedFont = await verified.file(fontPath)?.async('uint8array')
  if (!embeddedFont) throw new EpubError('成品中没有找到霞鹜文楷字体')
  const [sourceFontHash, embeddedFontHash] = await Promise.all([sha256(fontBytes), sha256(embeddedFont)])
  if (sourceFontHash !== embeddedFontHash) throw new EpubError('嵌入字体的校验值不一致')

  const checks: ValidationCheck[] = [
    { label: 'EPUB 容器', detail: 'mimetype 位于首项且未压缩', status: 'pass' },
    { label: '内容清单', detail: `${verifiedManifest.length} 个资源全部可解析`, status: 'pass' },
    { label: '阅读顺序', detail: `${getElements(verifiedOpf, 'itemref').length} 个 spine 引用有效`, status: 'pass' },
    { label: '样式注入', detail: `${linkedDocuments} 个内容文档已切换字体`, status: 'pass' },
    { label: '字体完整性', detail: `SHA-256 ${sourceFontHash.slice(0, 16)}…`, status: 'pass' },
  ]

  emit(onProgress, 100, '转换完成', '所有结构与字体校验均已通过')
  const blob = new Blob([archive], { type: EPUB_MIMETYPE })
  return {
    blob,
    filename: safeFilename(title, originalFilename),
    report: {
      title,
      epubVersion: version,
      contentDocuments: contentDocuments.length,
      originalFontCount: originalFonts.length,
      outputBytes: archive.byteLength,
      fontSha256: sourceFontHash,
      checks,
    },
  }
}

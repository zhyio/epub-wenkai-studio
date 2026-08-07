import { useEffect, useMemo, useRef, useState, type CSSProperties, type DragEvent, type PointerEvent } from 'react'
import {
  ArrowDownToLine,
  BookOpenText,
  Check,
  CheckCircle2,
  ChevronRight,
  CircleAlert,
  FileArchive,
  Fingerprint,
  Github,
  LoaderCircle,
  LockKeyhole,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Type,
  UploadCloud,
  WandSparkles,
  Zap,
} from 'lucide-react'
import type { ConversionResult, WorkerProgress, WorkerResponse } from './lib/types'

type AppStatus = 'idle' | 'ready' | 'processing' | 'success' | 'error'

const FONT_URL = 'https://raw.githubusercontent.com/lxgw/LxgwWenKai/v1.511/fonts/TTF/LXGWWenKai-Regular.ttf'
const LICENSE_URL = new URL('fonts/OFL.txt', document.baseURI).toString()

const formatBytes = (bytes: number) => {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1024 ** 2).toFixed(1)} MB`
}

const STAGES = ['读取书籍', '解析目录', '准备字体', '替换样式', '重新封装', '二次校验']

function App() {
  const inputRef = useRef<HTMLInputElement>(null)
  const workerRef = useRef<Worker | null>(null)
  const downloadUrlRef = useRef<string | null>(null)
  const [status, setStatus] = useState<AppStatus>('idle')
  const [file, setFile] = useState<File | null>(null)
  const [dragging, setDragging] = useState(false)
  const [progress, setProgress] = useState<WorkerProgress>({
    percent: 0,
    stage: '等待文件',
    detail: '上传 EPUB 后开始本地转换',
  })
  const [result, setResult] = useState<ConversionResult | null>(null)
  const [error, setError] = useState('')

  const activeStage = useMemo(() => Math.max(0, STAGES.indexOf(progress.stage)), [progress.stage])

  useEffect(
    () => () => {
      workerRef.current?.terminate()
      if (downloadUrlRef.current) URL.revokeObjectURL(downloadUrlRef.current)
    },
    [],
  )

  const clearResult = () => {
    workerRef.current?.terminate()
    workerRef.current = null
    if (downloadUrlRef.current) URL.revokeObjectURL(downloadUrlRef.current)
    downloadUrlRef.current = null
    setResult(null)
    setError('')
  }

  const selectFile = (nextFile?: File) => {
    clearResult()
    if (!nextFile) return
    if (!nextFile.name.toLowerCase().endsWith('.epub')) {
      setFile(null)
      setError('请选择 .epub 格式的电子书')
      setStatus('error')
      return
    }
    if (nextFile.size === 0) {
      setFile(null)
      setError('这个文件是空的，无法处理')
      setStatus('error')
      return
    }
    setFile(nextFile)
    setStatus('ready')
    setProgress({ percent: 0, stage: '等待开始', detail: '文件只会在当前浏览器中处理' })
  }

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    setDragging(false)
    selectFile(event.dataTransfer.files[0])
  }

  const beginConversion = () => {
    if (!file || status === 'processing') return
    clearResult()
    setStatus('processing')
    setProgress({ percent: 1, stage: '读取书籍', detail: '正在启动本地转换引擎' })

    const worker = new Worker(new URL('./workers/epub.worker.ts', import.meta.url), { type: 'module' })
    workerRef.current = worker
    worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
      const message = event.data
      if (message.type === 'progress') {
        setProgress({ percent: message.percent, stage: message.stage, detail: message.detail })
        return
      }
      worker.terminate()
      workerRef.current = null
      if (message.type === 'error') {
        setError(message.message)
        setStatus('error')
        return
      }
      setResult(message.result)
      downloadUrlRef.current = URL.createObjectURL(message.result.blob)
      setStatus('success')
    }
    worker.onerror = () => {
      worker.terminate()
      workerRef.current = null
      setError('转换线程意外终止，请刷新页面后重试')
      setStatus('error')
    }
    worker.postMessage({ file, fontUrl: FONT_URL, licenseUrl: LICENSE_URL })
  }

  const reset = () => {
    clearResult()
    setFile(null)
    setStatus('idle')
    setProgress({ percent: 0, stage: '等待文件', detail: '上传 EPUB 后开始本地转换' })
    if (inputRef.current) inputRef.current.value = ''
  }

  const handleTilt = (event: PointerEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect()
    const x = (event.clientX - rect.left) / rect.width - 0.5
    const y = (event.clientY - rect.top) / rect.height - 0.5
    event.currentTarget.style.setProperty('--rotate-x', `${-y * 4}deg`)
    event.currentTarget.style.setProperty('--rotate-y', `${x * 5}deg`)
  }

  const clearTilt = (event: PointerEvent<HTMLDivElement>) => {
    event.currentTarget.style.setProperty('--rotate-x', '0deg')
    event.currentTarget.style.setProperty('--rotate-y', '0deg')
  }

  return (
    <main className="app-shell">
      <style>{`@font-face { font-family: "LXGW Display"; src: url("${FONT_URL}") format("truetype"); font-display: swap; }`}</style>
      <div className="ambient ambient-a" />
      <div className="ambient ambient-b" />
      <div className="noise" />

      <nav className="topbar" aria-label="主导航">
        <a className="brand" href="#top" aria-label="霞鹜排印所首页">
          <span className="brand-mark"><Type size={18} strokeWidth={2.4} /></span>
          <span>霞鹜排印所</span>
        </a>
        <div className="topbar-meta">
          <span className="local-pill"><span className="pulse-dot" />本地处理</span>
          <a
            className="icon-link"
            href="https://github.com/zhyio/epub-wenkai-studio"
            target="_blank"
            rel="noreferrer"
            aria-label="查看 GitHub 仓库"
          >
            <Github size={19} />
          </a>
        </div>
      </nav>

      <section className="hero" id="top">
        <div className="eyebrow"><Sparkles size={14} /> EPUB FONT LAB · 01</div>
        <h1>
          给电子书换上
          <span className="hero-accent">一笔好字。</span>
        </h1>
        <p className="hero-copy">
          上传 EPUB，自动嵌入霞鹜文楷、覆盖全文字体，并在下载前完成容器、清单、阅读顺序与字体哈希校验。
        </p>
        <div className="hero-tags" aria-label="产品特点">
          <span><LockKeyhole size={15} />不上传书籍</span>
          <span><Zap size={15} />后台线程处理</span>
          <span><ShieldCheck size={15} />下载前二次校验</span>
        </div>
      </section>

      <section className="studio-grid" aria-label="EPUB 转换工作台">
        <div
          className={`workbench tilt-card ${dragging ? 'is-dragging' : ''}`}
          onPointerMove={handleTilt}
          onPointerLeave={clearTilt}
        >
          <div className="card-glow" />
          <div className="section-label"><span>01</span> INPUT / EPUB</div>

          {status !== 'success' ? (
            <>
              <div
                className={`dropzone ${file ? 'has-file' : ''}`}
                onDragEnter={(event) => { event.preventDefault(); setDragging(true) }}
                onDragOver={(event) => event.preventDefault()}
                onDragLeave={(event) => {
                  if (!event.currentTarget.contains(event.relatedTarget as Node)) setDragging(false)
                }}
                onDrop={handleDrop}
                onClick={() => status !== 'processing' && inputRef.current?.click()}
                role="button"
                tabIndex={0}
                onKeyDown={(event) => {
                  if ((event.key === 'Enter' || event.key === ' ') && status !== 'processing') inputRef.current?.click()
                }}
                aria-label="选择或拖入 EPUB 文件"
              >
                <input
                  ref={inputRef}
                  type="file"
                  accept=".epub,application/epub+zip"
                  onChange={(event) => selectFile(event.target.files?.[0])}
                  hidden
                />
                <div className="drop-orbit">
                  <span className="orbit-dot" />
                  {file ? <FileArchive size={32} /> : <UploadCloud size={32} />}
                </div>
                {file ? (
                  <div className="file-summary">
                    <strong>{file.name}</strong>
                    <span>{formatBytes(file.size)} · EPUB 已就绪</span>
                  </div>
                ) : (
                  <div className="drop-copy">
                    <strong>{dragging ? '松手，开始排印' : '把 EPUB 拖到这里'}</strong>
                    <span>或点击选择文件</span>
                  </div>
                )}
                <div className="drop-scanline" />
              </div>

              {status === 'processing' && (
                <div className="progress-panel" aria-live="polite">
                  <div className="progress-head">
                    <div>
                      <span className="micro-label">PROCESSING</span>
                      <strong>{progress.stage}</strong>
                    </div>
                    <span className="progress-number">{Math.round(progress.percent)}%</span>
                  </div>
                  <div className="progress-track"><span style={{ width: `${progress.percent}%` }} /></div>
                  <p><LoaderCircle size={14} className="spin" /> {progress.detail}</p>
                </div>
              )}

              {status === 'error' && error && (
                <div className="error-banner" role="alert">
                  <CircleAlert size={18} />
                  <div><strong>无法完成转换</strong><span>{error}</span></div>
                </div>
              )}

              <button
                className="primary-button"
                type="button"
                disabled={!file || status === 'processing'}
                onClick={beginConversion}
              >
                {status === 'processing' ? (
                  <><LoaderCircle className="spin" size={19} />正在排印</>
                ) : (
                  <><WandSparkles size={19} />替换并校验<ChevronRight size={18} /></>
                )}
              </button>
            </>
          ) : result ? (
            <div className="success-panel">
              <div className="confetti" aria-hidden="true">
                {Array.from({ length: 18 }, (_, index) => <i key={index} style={{ '--i': index } as CSSProperties} />)}
              </div>
              <div className="success-icon"><Check size={30} /></div>
              <span className="micro-label">READY TO READ</span>
              <h2>排印完成，校验通过。</h2>
              <p>{result.filename}</p>
              <div className="result-metrics">
                <span><strong>{result.report.contentDocuments}</strong>内容文档</span>
                <span><strong>{formatBytes(result.report.outputBytes)}</strong>成品体积</span>
                <span><strong>EPUB {result.report.epubVersion}</strong>原格式保留</span>
              </div>
              <a className="download-button" href={downloadUrlRef.current ?? undefined} download={result.filename}>
                <ArrowDownToLine size={20} />下载霞鹜文楷版
              </a>
              <button className="text-button" type="button" onClick={reset}>
                <RefreshCw size={15} />处理另一本书
              </button>
            </div>
          ) : null}
        </div>

        <aside className="process-card">
          <div className="section-label"><span>02</span> VALIDATION</div>
          <div className="font-specimen">
            <div className="specimen-top"><span>霞鹜文楷</span><span>v1.511</span></div>
            <div className="specimen-glyph">永</div>
            <p>起笔有锋，落笔有温度。</p>
          </div>

          <ol className="stage-list">
            {STAGES.map((stage, index) => {
              const complete = status === 'success' || (status === 'processing' && index < activeStage)
              const current = status === 'processing' && index === activeStage
              return (
                <li className={`${complete ? 'complete' : ''} ${current ? 'current' : ''}`} key={stage}>
                  <span className="stage-node">{complete ? <Check size={13} /> : String(index + 1).padStart(2, '0')}</span>
                  <div><strong>{stage}</strong><span>{['确认容器可解析', '核对 OPF 与 spine', '写入完整 TTF 字体', '覆盖全部 XHTML', '规范化 ZIP 条目', '哈希与资源复检'][index]}</span></div>
                </li>
              )
            })}
          </ol>

          {result && (
            <div className="check-results">
              {result.report.checks.map((check) => (
                <div className="check-row" key={check.label}>
                  <CheckCircle2 size={16} />
                  <div><strong>{check.label}</strong><span>{check.detail}</span></div>
                </div>
              ))}
            </div>
          )}
        </aside>
      </section>

      <section className="trust-strip" aria-label="处理说明">
        <div><Fingerprint size={23} /><span><strong>FONT HASH</strong>嵌入前后逐字节一致</span></div>
        <div><BookOpenText size={23} /><span><strong>APPLE BOOKS</strong>导入后选择“原始”字体</span></div>
        <div><ShieldCheck size={23} /><span><strong>LOCAL ONLY</strong>页面关闭后不留书籍副本</span></div>
      </section>

      <footer>
        <span>霞鹜排印所 / EPUB WENKAI STUDIO</span>
        <span>字体遵循 SIL Open Font License 1.1</span>
      </footer>
    </main>
  )
}

export default App

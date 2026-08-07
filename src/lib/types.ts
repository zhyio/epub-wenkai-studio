export type CheckStatus = 'pass' | 'warn'

export interface ValidationCheck {
  label: string
  detail: string
  status: CheckStatus
}

export interface ConversionReport {
  title: string
  epubVersion: string
  contentDocuments: number
  originalFontCount: number
  outputBytes: number
  fontSha256: string
  checks: ValidationCheck[]
}

export interface ConversionResult {
  blob: Blob
  filename: string
  report: ConversionReport
}

export interface WorkerProgress {
  percent: number
  stage: string
  detail: string
}

export type WorkerResponse =
  | ({ type: 'progress' } & WorkerProgress)
  | { type: 'success'; result: ConversionResult }
  | { type: 'error'; message: string }

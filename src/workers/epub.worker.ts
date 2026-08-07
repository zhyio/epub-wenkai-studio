/// <reference lib="webworker" />

import { transformEpub } from '../lib/epub'
import type { WorkerResponse } from '../lib/types'

interface WorkerRequest {
  file: File
  fontUrl: string
  licenseUrl: string
}

const scope = self as DedicatedWorkerGlobalScope

scope.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  try {
    const [fontResponse, licenseResponse] = await Promise.all([
      fetch(event.data.fontUrl),
      fetch(event.data.licenseUrl),
    ])
    if (!fontResponse.ok || !licenseResponse.ok) throw new Error('无法载入内置的霞鹜文楷资源')

    const fontBytes = new Uint8Array(await fontResponse.arrayBuffer())
    const licenseText = await licenseResponse.text()
    const result = await transformEpub(
      event.data.file,
      event.data.file.name,
      fontBytes,
      licenseText,
      (progress) => scope.postMessage({ type: 'progress', ...progress } satisfies WorkerResponse),
    )
    scope.postMessage({ type: 'success', result } satisfies WorkerResponse)
  } catch (error) {
    const message = error instanceof Error ? error.message : '转换过程中出现未知错误'
    scope.postMessage({ type: 'error', message } satisfies WorkerResponse)
  }
}

export {}

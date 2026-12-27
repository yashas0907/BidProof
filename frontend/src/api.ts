import type { Analysis, Health, Sample } from './types'

export class ApiError extends Error {
  /** `starting` means that the host answered for the app, because the app itself is not up yet. */
  constructor(message: string, readonly status: number, readonly starting = false) { super(message) }
}

async function read<T>(response: Response): Promise<T> {
  if (response.ok) return response.status === 204 ? (undefined as T) : response.json()
  const body = await response.json().catch(() => null)
  const detail = typeof body?.detail === 'string' ? body.detail : 'The server could not handle this request. Please try again.'
  throw new ApiError(detail, response.status, !body?.detail && [502, 503, 504].includes(response.status))
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response
  try {
    response = await fetch(`/api${path}`, init)
  } catch {
    throw new ApiError('The BidProof server cannot be reached. Check your connection and try again.', 0)
  }
  return read<T>(response)
}

/** Free hosting puts an idle server to sleep. While it starts, which takes about a minute, this asks again. */
async function patient<T>(path: string, init?: RequestInit): Promise<T> {
  for (let left = 18; ; left--) {
    try { return await call<T>(path, init) } catch (e) {
      if (!(e instanceof ApiError && e.starting) || !left) throw e
      await new Promise((done) => setTimeout(done, 5000))
    }
  }
}

export const getHealth = () => patient<Health>('/health')
export const getSamples = () => patient<Sample[]>('/samples')
export const getAnalysis = (id: string) => patient<Analysis>(`/analyses/${encodeURIComponent(id)}`)
export const deleteAnalysis = (id: string) => call<void>(`/analyses/${encodeURIComponent(id)}`, { method: 'DELETE' })
export const retryAnalysis = (id: string) => call<{ id: string }>(`/analyses/${encodeURIComponent(id)}/retry`, { method: 'POST' })
export const runSample = (scenario: string, mode: 'live' | 'recorded') =>
  patient<{ id: string }>('/samples/run', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ scenario, mode }),
  })
export const pageUrl = (id: string, doc: string, page: number, small = false) => `/api/analyses/${id}/documents/${doc}/pages/${page}.png${small ? '?small=true' : ''}`

async function fetchFile(path: string): Promise<{ blob: Blob; name: string }> {
  let response: Response
  try { response = await fetch(`/api${path}`) } catch { throw new ApiError('The BidProof server cannot be reached. Check your connection and try again.', 0) }
  if (!response.ok) return read(response)
  const name = /filename="?([^";]+)/.exec(response.headers.get('content-disposition') ?? '')?.[1] ?? path.split('/').pop()!
  return { blob: await response.blob(), name }
}
export const exportFile = (id: string, kind: 'pdf' | 'csv') => fetchFile(`/analyses/${id}/export.${kind}`)
export const getSampleFile = async (path: string) => {
  const { blob } = await fetchFile(`/samples/files/${path}`)
  return new File([blob], path.split('/').pop()!, { type: 'application/pdf', lastModified: 0 })
}

export function validateFile(file: File) {
  const form = new FormData()
  form.append('file', file)
  return call<{ pages: number; unreadable_pages: number[]; preview: string }>('/validate', { method: 'POST', body: form })
}

/** Uses XMLHttpRequest because fetch cannot report upload progress. */
export function createAnalysis(tender: File[], vendor: File[], onProgress: (share: number) => void): Promise<{ id: string }> {
  const form = new FormData()
  tender.forEach((f) => form.append('tender', f))
  vendor.forEach((f) => form.append('vendor', f))
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open('POST', '/api/analyses')
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total)
    xhr.onerror = () => reject(new ApiError('The upload was interrupted. Check your connection and try again.', 0))
    xhr.onload = () => read<{ id: string }>(new Response(xhr.responseText, { status: xhr.status })).then(resolve, reject)
    xhr.send(form)
  })
}

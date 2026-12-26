import { Check, Download, LoaderCircle } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { exportFile } from '../api'

/** Building the dossier can take a second or two on a small server, so the button says what is happening. */
export function ExportButton({ id, kind, label }: { id: string; kind: 'pdf' | 'csv'; label: string }) {
  const [state, setState] = useState<'idle' | 'busy' | 'done' | 'failed'>('idle')
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  async function save() {
    if (state === 'busy') return
    clearTimeout(timer.current)
    setState('busy')
    try {
      const { blob, name } = await exportFile(id, kind)
      const link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: name })
      link.click()
      setTimeout(() => URL.revokeObjectURL(link.href), 10_000)
      setState('done')
    } catch {
      setState('failed')
    }
    timer.current = setTimeout(() => setState('idle'), 4000)
  }
  const Icon = state === 'busy' ? LoaderCircle : state === 'done' ? Check : Download
  return (
    <button type="button" onClick={save} aria-disabled={state === 'busy'} aria-live="polite" className="btn btn-quiet flex-1 whitespace-nowrap px-3">
      <Icon size={17} className={`shrink-0 ${state === 'busy' ? 'animate-spin' : state === 'done' ? 'text-ok' : ''}`} aria-hidden />
      {state === 'busy' ? 'Preparing…' : state === 'done' ? 'Downloaded' : state === 'failed' ? 'Failed. Try again' : label}
    </button>
  )
}

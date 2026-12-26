import { CircleAlert, FileText, FileUp, LoaderCircle, X } from 'lucide-react'
import { useId, useRef, useState } from 'react'
import { createAnalysis, validateFile } from '../api'
import { plural } from '../lib'
import type { Health } from '../types'

interface Item { key: string; file: File; state: 'checking' | 'ok' | 'bad'; note: string }

export function NewAnalysis({ health }: { health: Health | null }) {
  const [tender, setTender] = useState<Item[]>([])
  const [vendor, setVendor] = useState<Item[]>([])
  const [agreed, setAgreed] = useState(false)
  const [progress, setProgress] = useState<number | null>(null)
  const [error, setError] = useState('')
  const all = [...tender, ...vendor]
  const good = (list: Item[]) => list.filter((i) => i.state === 'ok')
  const limit = health?.limits.max_files ?? 20
  const blocker = health && !health.live_available ? 'This server has no Gemini key, so it can only show recorded samples.'
    : !good(tender).length ? 'Add the tender PDF.' : !good(vendor).length ? 'Add at least one of your documents.'
      : all.some((i) => i.state === 'checking') ? 'Checking your files…' : all.some((i) => i.state === 'bad') ? 'Remove the files that could not be read.'
        : all.length > limit ? `Use at most ${limit} files.` : !agreed ? 'Confirm the privacy note.' : ''

  async function submit() {
    setError('')
    setProgress(0)
    try {
      const { id } = await createAnalysis(good(tender).map((i) => i.file), good(vendor).map((i) => i.file), setProgress)
      location.hash = `/a/${id}`
    } catch (e) {
      setError((e as Error).message)
      setProgress(null)
    }
  }

  return (
    <div className="mx-auto max-w-5xl px-4 py-10 sm:px-6">
      <h1 className="text-4xl font-bold">Check a tender</h1>
      <p className="mt-2 max-w-[65ch] text-lg text-soft">Add the tender and the documents you would send with your bid. PDF only, up to {health?.limits.max_file_mb ?? 15}&nbsp;MB each.</p>
      <div className="mt-8 grid gap-5 lg:grid-cols-2">
        <Drop title="Tender" hint="The tender document, plus any corrigendum or addendum" items={tender} setItems={setTender} max={health?.limits.max_file_mb ?? 15} />
        <Drop title="Your documents" hint="GST, PAN, Udyam, turnover certificate, licences, work orders, declarations" items={vendor} setItems={setVendor} max={health?.limits.max_file_mb ?? 15} />
      </div>
      <label className="panel mt-5 flex cursor-pointer gap-3 p-4">
        <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} className="mt-1 size-5 shrink-0 accent-stamp" />
        <span>
          <span className="font-semibold">I will not upload confidential documents.</span>{' '}
          <span className="text-soft">Text from these files goes to Google Gemini’s free service, and Google may use it to improve its products. Files are deleted from this server after {health?.retention_hours ?? 24} hours, or when you delete the check.</span>
        </span>
      </label>
      {error && <p role="alert" className="mt-5 flex gap-2 rounded-control bg-bad-tint p-3 text-bad"><CircleAlert size={20} className="mt-0.5 shrink-0" aria-hidden />{error}</p>}
      <div className="mt-6 flex flex-wrap items-center gap-4">
        <button type="button" onClick={submit} disabled={!!blocker || progress !== null} className="btn btn-primary min-h-12 px-6 text-lg">
          {progress === null ? 'Start the check' : progress < 1 ? `Uploading ${Math.round(progress * 100)}%` : <><LoaderCircle size={19} className="animate-spin" aria-hidden />Starting…</>}
        </button>
        <span className="text-soft" aria-live="polite">{progress === null && blocker}</span>
      </div>
      <p className="mt-10 border-t border-line pt-5 text-soft">
        No documents at hand? Download the fictional <a className="text-stamp underline" href="/api/samples/files/tender/SAMPLE-Tender-LED-Street-Lights.pdf">sample tender</a> and{' '}
        <a className="text-stamp underline" href="/api/samples/files/vendor-shakti-deep/04-CA-Turnover-Certificate.pdf">turnover certificate</a>, or <a className="text-stamp underline" href="#/">open a sample check</a>.
      </p>
    </div>
  )
}

function Drop({ title, hint, items, setItems, max }: {
  title: string; hint: string; items: Item[]; setItems: React.Dispatch<React.SetStateAction<Item[]>>; max: number
}) {
  const input = useRef<HTMLInputElement>(null)
  const id = useId()
  const [over, setOver] = useState(false)

  function add(files: FileList | null) {
    for (const file of files ?? []) {
      const key = `${file.name}:${file.size}:${file.lastModified}`
      if (items.some((i) => i.key === key)) continue
      const problem = file.size === 0 ? 'This file is empty.' : file.size > max * 1024 * 1024 ? `Larger than ${max} MB.` : ''
      setItems((list) => [...list, { key, file, state: problem ? 'bad' : 'checking', note: problem }])
      if (problem) continue
      const settle = (state: Item['state'], note: string) => setItems((list) => list.map((i) => (i.key === key ? { ...i, state, note } : i)))
      validateFile(file).then(
        (r) => settle('ok', plural(r.pages, 'page') + (r.unreadable_pages.length ? `. No readable text on page ${r.unreadable_pages.join(', ')}` : '')),
        (e: Error) => settle('bad', e.message))
    }
    if (input.current) input.current.value = ''
  }

  return (
    <section className="panel flex flex-col p-5" aria-labelledby={id}>
      <h2 id={id} className="text-xl font-bold">{title}</h2>
      <p className="text-soft lg:min-h-[3.2rem]">{hint}</p>
      <button type="button" onClick={() => input.current?.click()}
        onDragOver={(e) => { e.preventDefault(); setOver(true) }} onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); add(e.dataTransfer.files) }}
        className={`mt-4 flex min-h-32 flex-col items-center justify-center gap-2 rounded-control border-2 border-dashed px-4 transition-colors ${over ? 'border-stamp bg-stamp-tint' : 'border-[#9dabbd] hover:border-stamp hover:bg-stamp-tint/50'}`}>
        <FileUp size={26} className="text-stamp" aria-hidden />
        <span><span className="font-semibold text-stamp">Choose PDFs</span> or drop them here</span>
      </button>
      <input ref={input} type="file" accept="application/pdf,.pdf" multiple hidden onChange={(e) => add(e.target.files)} aria-label={`${title} files`} />
      {items.length > 0 && (
        <ul className="mt-4 divide-y divide-line border-t border-line">
          {items.map((i) => (
            <li key={i.key} className="flex items-center gap-3 py-2">
              {i.state === 'checking' ? <LoaderCircle size={20} className="animate-spin text-soft" aria-hidden />
                : i.state === 'bad' ? <CircleAlert size={20} className="text-bad" aria-hidden /> : <FileText size={20} className="text-stamp" aria-hidden />}
              <div className="min-w-0 flex-1">
                <div className="truncate font-semibold">{i.file.name}</div>
                <div className={`text-[0.95rem] ${i.state === 'bad' ? 'text-bad' : 'text-soft'}`}>{i.state === 'checking' ? 'Checking…' : i.note}</div>
              </div>
              <button type="button" onClick={() => setItems((l) => l.filter((x) => x.key !== i.key))} aria-label={`Remove ${i.file.name}`}
                className="grid size-10 place-items-center rounded-control text-soft hover:bg-desk hover:text-ink"><X size={18} aria-hidden /></button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

import { CircleAlert, FileCheck2, FilePlus2, FileUp, LoaderCircle, X } from 'lucide-react'
import { useId, useRef, useState } from 'react'
import { createAnalysis, getSampleFile, getSamples, validateFile } from '../api'
import { plural } from '../lib'
import type { Health } from '../types'

interface Item { key: string; file: File; state: 'checking' | 'ok' | 'bad'; note: string }
type SetItems = React.Dispatch<React.SetStateAction<Item[]>>
const SAMPLE = 'gaps'

/** Lists each file at once and lets the server check that it is a readable PDF. */
function addFiles(files: File[], items: Item[], setItems: SetItems, max: number) {
  for (const file of files) {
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
}

export function NewAnalysis({ health }: { health: Health | null }) {
  const [tender, setTender] = useState<Item[]>([])
  const [vendor, setVendor] = useState<Item[]>([])
  const [agreed, setAgreed] = useState(false)
  const [progress, setProgress] = useState<number | null>(null)
  const [error, setError] = useState('')
  const [sample, setSample] = useState<'idle' | 'busy' | 'done'>('idle')
  const max = health?.limits.max_file_mb ?? 15
  const all = [...tender, ...vendor]
  const added = sample === 'done' && all.length > 0 // they can be added again after all files were removed
  const good = (list: Item[]) => list.filter((i) => i.state === 'ok')
  const limit = health?.limits.max_files ?? 20
  const blocker = health && !health.live_available ? 'This server has no Gemini key, so it can only show recorded samples.'
    : !good(tender).length ? 'Add the tender PDF.' : !good(vendor).length ? 'Add at least one of your documents.'
      : all.some((i) => i.state === 'checking') ? 'Checking your files…' : all.some((i) => i.state === 'bad') ? 'Remove the files that could not be read.'
        : all.length > limit ? `Use at most ${limit} files.` : !agreed ? 'Confirm the privacy note.' : ''

  async function addSample() {
    setSample('busy')
    setError('')
    try {
      const { paths } = (await getSamples()).find((x) => x.id === SAMPLE)!
      const files = await Promise.all(paths.map(async (x) => ({ role: x.role, file: await getSampleFile(x.path) })))
      addFiles(files.filter((x) => x.role === 'tender').map((x) => x.file), tender, setTender, max)
      addFiles(files.filter((x) => x.role === 'vendor').map((x) => x.file), vendor, setVendor, max)
      setSample('done')
    } catch (e) {
      setError((e as Error).message)
      setSample('idle')
    }
  }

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
      <p className="mt-2 max-w-[65ch] text-lg text-soft">Add the tender and the documents you would send with your bid. PDF only, up to {max}&nbsp;MB each.</p>
      <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-3">
        <button type="button" onClick={addSample} disabled={added || sample === 'busy' || progress !== null} className="btn btn-quiet">
          {sample === 'busy' ? <LoaderCircle size={18} className="animate-spin" aria-hidden /> : added ? <FileCheck2 size={18} aria-hidden /> : <FilePlus2 size={18} aria-hidden />}
          {sample === 'busy' ? 'Adding…' : added ? 'Sample files added' : 'Add sample files'}
        </button>
        <span className="text-soft">{added ? 'Confirm the note below, then start. This will be a live run.' : 'Nothing at hand? Use a fictional tender and the papers of a fictional business.'}</span>
      </div>
      <div className="mt-6 grid items-start gap-5 lg:grid-cols-2">
        <Drop title="Tender" hint="The tender document, plus any corrigendum or addendum" items={tender} setItems={setTender} max={max} />
        <Drop title="Your documents" hint="GST, PAN, Udyam, turnover certificate, licences, work orders, declarations" items={vendor} setItems={setVendor} max={max} />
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
    </div>
  )
}

function Drop({ title, hint, items, setItems, max }: {
  title: string; hint: string; items: Item[]; setItems: SetItems; max: number
}) {
  const input = useRef<HTMLInputElement>(null)
  const id = useId()
  const [over, setOver] = useState(false)

  function add(files: FileList | null) {
    addFiles([...(files ?? [])], items, setItems, max)
    if (input.current) input.current.value = ''
  }

  return (
    <section className="panel flex flex-col p-5" aria-labelledby={id}>
      <h2 id={id} className="text-xl font-bold">{title}</h2>
      <p className="text-soft lg:min-h-[3.2rem]">{hint}</p>
      <button type="button" onClick={() => input.current?.click()}
        onDragOver={(e) => { e.preventDefault(); setOver(true) }} onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); add(e.dataTransfer.files) }}
        className={`mt-4 flex items-center justify-center gap-x-3 gap-y-2 rounded-control ${items.length ? 'min-h-14' : 'min-h-32 flex-col'} border-2 border-dashed px-4 transition-colors ${over ? 'border-stamp bg-stamp-tint' : 'border-[#9dabbd] hover:border-stamp hover:bg-stamp-tint/50'}`}>
        <FileUp size={26} className="text-stamp" aria-hidden />
        <span><span className="font-semibold text-stamp">{items.length ? 'Add more PDFs' : 'Choose PDFs'}</span><span className="pointer-coarse:hidden"> or drop them here</span></span>
      </button>
      <input ref={input} type="file" accept="application/pdf,.pdf" multiple hidden onChange={(e) => add(e.target.files)} aria-label={`${title} files`} />
      {items.length > 0 && (
        <ul className="mt-3 divide-y divide-line">
          {items.map((i) => (
            <li key={i.key} className="flex items-center gap-3">
              {i.state === 'checking' ? <LoaderCircle size={20} className="shrink-0 animate-spin text-soft" aria-hidden />
                : i.state === 'bad' ? <CircleAlert size={20} className="shrink-0 text-bad" aria-hidden /> : <FileCheck2 size={20} className="shrink-0 text-ok" aria-hidden />}
              <div className="flex min-w-0 flex-1 flex-wrap items-baseline justify-between gap-x-4 py-1.5">
                <span className="max-w-full truncate font-semibold">{i.file.name}</span>
                <span className={`text-[0.95rem] ${i.state === 'bad' ? 'text-bad' : 'text-soft'}`}>{i.state === 'checking' ? 'Checking…' : i.note}</span>
              </div>
              <button type="button" onClick={() => setItems((l) => l.filter((x) => x.key !== i.key))} aria-label={`Remove ${i.file.name}`}
                className="grid size-11 shrink-0 place-items-center rounded-control pointer-fine:size-9 text-soft hover:bg-desk hover:text-ink"><X size={18} aria-hidden /></button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

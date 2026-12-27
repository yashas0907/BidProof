import { ArrowRight, CircleAlert, FileCheck2, FilePlus2, FileText, LoaderCircle, Plus, X } from 'lucide-react'
import { useId, useRef, useState } from 'react'
import { createAnalysis, getSampleFile, getSamples, validateFile } from '../api'
import { bend, type Tie, Ties } from '../components/Ties'
import { plural } from '../lib'
import type { Health } from '../types'

interface Item { key: string; file: File; state: 'checking' | 'ok' | 'bad'; note: string; preview?: string }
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
    const settle = (change: Partial<Item>) => setItems((list) => list.map((i) => (i.key === key ? { ...i, ...change } : i)))
    validateFile(file).then(
      (r) => settle({ state: 'ok', preview: r.preview, note: plural(r.pages, 'page') + (r.unreadable_pages.length ? `. No readable text on page ${r.unreadable_pages.join(', ')}` : '') }),
      (e: Error) => settle({ state: 'bad', note: e.message }))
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

  // The line is loose until a side holds at least one readable file.
  const line = (side: 'tender' | 'vendor', ready: boolean): Tie => ({
    id: `${side}-${ready}`, color: ready ? 'var(--color-mark)' : 'var(--color-desk-line)', width: ready ? 6 : 3, dashed: !ready, path: (at) => {
      const [zone, gutter, start] = [at(side), at('gutter'), at('start')]
      return zone && gutter && start ? bend([[side === 'tender' ? zone.right : zone.left, zone.top + 90], [gutter.x, zone.top + 90], [gutter.x, start.top]]) : null
    },
  })

  return (
    <div className="on-desk flex-1 pb-16 pt-8 short:pb-8 short:pt-3">
      <div className="wrap relative isolate">
        <Ties ties={[line('tender', good(tender).length > 0), line('vendor', good(vendor).length > 0)]} />
        <div className="flex flex-wrap items-end justify-between gap-x-10 gap-y-4 lg:flex-nowrap">
          <div>
            <h1 className="display text-[clamp(2.9rem,5vw,4.2rem)] short:text-[2.9rem]">Check a tender</h1>
            <p className="mt-2.5 max-w-[62ch] text-lg text-desk-soft">Drop in the tender and the papers you would send with your bid. PDF only, up to {max}&nbsp;MB each.</p>
          </div>
          <div className="max-w-[24rem] lg:shrink-0">
            <button type="button" onClick={addSample} disabled={added || sample === 'busy' || progress !== null} className="btn btn-ghost">
              {sample === 'busy' ? <LoaderCircle size={18} className="animate-spin" aria-hidden /> : added ? <FileCheck2 size={18} aria-hidden /> : <FilePlus2 size={18} aria-hidden />}
              {sample === 'busy' ? 'Adding…' : added ? 'Sample files added' : 'Add sample files'}
            </button>
            <p className="mt-1.5 text-[0.95rem] text-desk-soft">{added ? 'Confirm the note below, then start. This will be a live run.' : 'Nothing at hand? Use a fictional tender and business.'}</p>
          </div>
        </div>
        <div className="mt-7 grid gap-y-5 short:mt-5 lg:grid-cols-[minmax(0,1fr)_3rem_minmax(0,1fr)] xl:grid-cols-[minmax(0,1fr)_5.5rem_minmax(0,1fr)]">
          <Drop tie="tender" title="Tender" hint="Add any corrigendum too." usual={['Tender document', 'Corrigendum']} items={tender} setItems={setTender} max={max} />
          <div data-tie="gutter" className="hidden self-stretch lg:block" aria-hidden />
          <Drop tie="vendor" title="Your documents" hint="Everything you would send with the bid." usual={['GST registration', 'PAN card', 'Udyam', 'Turnover certificate', 'Licences', 'Work orders', 'ISO certificate', 'Declarations']} items={vendor} setItems={setVendor} max={max} />
        </div>
        <section data-tie="start" className="sheet mt-5 grid items-center gap-x-10 gap-y-4 p-5 shadow-sheet lg:mt-9 lg:grid-cols-[minmax(0,1fr)_auto] lg:p-6 short:mt-8 short:py-4" aria-label="Start">
          <label className="flex cursor-pointer gap-3">
            <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} className="mt-0.5 size-6 shrink-0 accent-press" />
            <span className="max-w-[80ch]">
              <span className="font-[680]">I will not upload confidential documents.</span>{' '}
              <span className="text-soft">Text from these files goes to Google Gemini’s free service, and Google may use it to improve its products. Files are deleted from this server after {health?.retention_hours ?? 24} hours, or when you delete the check.</span>
            </span>
          </label>
          <div className="lg:text-right">
            <button type="button" onClick={submit} disabled={!!blocker || progress !== null} className="btn btn-primary min-h-13 px-7 text-lg max-sm:w-full">
              {progress === null ? <>Start the check<ArrowRight size={19} aria-hidden /></> : progress < 1 ? `Uploading ${Math.round(progress * 100)}%` : <><LoaderCircle size={19} className="animate-spin" aria-hidden />Starting…</>}
            </button>
            <p className="mt-1.5 min-h-[1.5em] max-w-[19rem] leading-snug text-soft lg:ml-auto" aria-live="polite">{progress === null && blocker}</p>
          </div>
          {error && <p role="alert" className="flex gap-2 rounded-control bg-bad-tint p-3 text-bad lg:col-span-2"><CircleAlert size={20} className="mt-0.5 shrink-0" aria-hidden />{error}</p>}
        </section>
      </div>
    </div>
  )
}

const PAGES = 'grid grid-cols-[repeat(auto-fill,minmax(6.4rem,1fr))] gap-x-3 gap-y-4'
const LARGE = 'grid grid-cols-[repeat(auto-fill,minmax(min(11rem,45%),1fr))] gap-x-3 gap-y-4' // the tender is one or two files, so its pages can be larger

/** One side of the desk. Every file lies there as its real first page. */
function Drop({ tie, title, hint, usual, items, setItems, max }: { tie: string; title: string; hint: string; usual: string[]; items: Item[]; setItems: SetItems; max: number }) {
  const input = useRef<HTMLInputElement>(null)
  const id = useId()
  const [over, setOver] = useState(false)

  function add(files: FileList | null) {
    addFiles([...(files ?? [])], items, setItems, max)
    if (input.current) input.current.value = ''
  }

  return (
    <section data-tie={tie} aria-labelledby={id} onDragOver={(e) => { e.preventDefault(); setOver(true) }} onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); add(e.dataTransfer.files) }}
      className={`rounded-sheet border-2 p-4 transition-colors sm:p-5 ${over ? 'border-white bg-white/15' : items.length ? 'border-desk-line' : 'border-dashed border-desk-line'}`}>
      <div className="flex items-start justify-between gap-x-4 gap-y-3 max-sm:flex-col">
        <div>
          <h2 id={id} className="heading text-[1.6rem]">{title}</h2>
          <p className="text-desk-soft">{hint}</p>
        </div>
        <button type="button" onClick={() => input.current?.click()} className={`btn shrink-0 whitespace-nowrap max-sm:w-full ${items.length ? 'btn-ghost' : 'btn-light'}`}><Plus size={19} aria-hidden />{items.length ? 'Add more PDFs' : 'Choose PDFs'}</button>
      </div>
      <input ref={input} type="file" accept="application/pdf,.pdf" multiple hidden onChange={(e) => add(e.target.files)} aria-label={`${title} files`} />
      {items.length === 0 ? (
        <ul className={`mt-4 max-sm:hidden grid gap-3 ${tie === 'tender' ? 'grid-cols-2' : 'grid-cols-4'}`} aria-label="Usual files">
          {usual.map((x) => <li key={x} className="grid aspect-[210/150] place-items-center rounded-[3px] border-2 border-dashed border-desk-line/70 p-1.5 text-center text-[0.95rem] leading-tight text-desk-soft">{x}</li>)}
        </ul>
      ) : (
        <ul className={`mt-4 ${tie === 'tender' ? LARGE : PAGES}`}>
          {items.map((i) => (
            <li key={i.key} className="lay relative">
              <div className="grid aspect-[210/260] w-full place-items-center overflow-hidden rounded-[3px] bg-white text-soft shadow-sheet">
                {i.preview ? <img src={i.preview} alt="" className="size-full object-cover object-top" />
                  : i.state === 'checking' ? <LoaderCircle size={24} className="animate-spin" aria-hidden /> : i.state === 'bad' ? <CircleAlert size={30} className="text-bad" aria-hidden /> : <FileText size={28} aria-hidden />}
              </div>
              <p className="mt-1.5 line-clamp-2 text-[0.95rem] font-[640] leading-tight [overflow-wrap:anywhere]" title={i.file.name}>{i.file.name.replace(/\.pdf$/i, '')}</p>
              <p className={`text-[0.95rem] leading-tight ${i.state === 'bad' ? 'text-bad-lit' : 'text-desk-soft'}`}>{i.state === 'checking' ? 'Checking…' : i.note}</p>
              <button type="button" onClick={() => setItems((l) => l.filter((x) => x.key !== i.key))} aria-label={`Remove ${i.file.name}`}
                className="group absolute -right-2.5 -top-2.5 grid size-11 place-items-center"><span className="grid size-7 place-items-center rounded-full bg-desk-deep text-white ring-2 ring-white transition-colors group-hover:bg-bad"><X size={16} strokeWidth={2.6} aria-hidden /></span></button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

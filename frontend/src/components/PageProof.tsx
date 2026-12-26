import { Maximize2, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { pageUrl } from '../api'
import { docName } from '../lib'
import type { Analysis, Citation } from '../types'

interface Sheet { doc: string; page: number; citations: Citation[] }

function toSheets(citations: Citation[]): Sheet[] {
  const sheets = new Map<string, Sheet>()
  for (const c of citations) {
    const key = `${c.document_id}:${c.page}`
    const sheet = sheets.get(key) ?? { doc: c.document_id, page: c.page, citations: [] }
    sheet.citations.push(c)
    sheets.set(key, sheet)
  }
  return [...sheets.values()]
}

/** Space kept to the left of a quotation, as a share of the page width, so that clause numbers stay in view. */
const GUTTER = 0.075

/** Enlarges the page so that the highlighted text fills the frame and can be read without opening the full page. */
function zoomFor(sheet: Sheet, zoomed: boolean): number {
  const boxes = sheet.citations.flatMap((c) => c.boxes)
  if (!zoomed || !boxes.length) return 1
  const width = Math.max(...boxes.map((b) => b.x + b.w)) - Math.min(...boxes.map((b) => b.x))
  return Math.min(1.75, Math.max(1, 1 / (width + GUTTER + 0.03)))
}

function Page({ a, sheet, zoomed = false }: { a: Analysis; sheet: Sheet; zoomed?: boolean }) {
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading')
  const frame = useRef<HTMLDivElement>(null)
  const boxes = sheet.citations.flatMap((c) => c.boxes)
  const size = a.documents.find((d) => d.id === sheet.doc)?.pages[sheet.page - 1]
  const top = boxes.length ? Math.min(...boxes.map((b) => b.y)) : 0
  const left = boxes.length ? Math.min(...boxes.map((b) => b.x)) : 0
  const zoom = zoomFor(sheet, zoomed)

  useEffect(() => {
    const scroller = frame.current?.parentElement
    if (state !== 'ready' || !scroller || !frame.current) return
    scroller.scrollTop = Math.max(0, top * frame.current.offsetHeight - 84)
    scroller.scrollLeft = Math.max(0, (left - GUTTER) * frame.current.offsetWidth)
  }, [state, top, left])

  return (
    <div ref={frame} className="relative bg-paper" style={{ width: `${zoom * 100}%`, aspectRatio: size ? `${size.width} / ${size.height}` : '210 / 297' }}>
      {state === 'loading' && <div className="pulse absolute inset-0 bg-desk" aria-label="Loading page" />}
      {state === 'failed' && <p className="p-6 text-soft">This page image could not be loaded. Reload to try again.</p>}
      <img src={pageUrl(a.id, sheet.doc, sheet.page)} alt={`${docName(a, sheet.doc)}, page ${sheet.page}`}
        onLoad={() => setState('ready')} onError={() => setState('failed')}
        className={`absolute inset-0 size-full ${state === 'ready' ? '' : 'invisible'}`} />
      {state === 'ready' && boxes.map((b, i) => (
        <span key={i} aria-hidden className="stroke absolute rounded-[2px] bg-mark mix-blend-multiply"
          style={{ left: `${b.x * 100}%`, top: `${b.y * 100}%`, width: `${b.w * 100}%`, height: `${b.h * 100}%`, animationDelay: `${Math.min(i, 6) * 90}ms` }} />
      ))}
    </div>
  )
}

/** Shows quotations highlighted on the page they came from. Several pages become tabs. */
export function PageProof({ a, citations, title }: { a: Analysis; citations: Citation[]; title: string }) {
  const sheets = useMemo(() => toSheets(citations), [citations])
  const [index, setIndex] = useState(0)
  const dialog = useRef<HTMLDialogElement>(null)
  const [open, setOpen] = useState(false)
  const sheet = sheets[Math.min(index, sheets.length - 1)]
  useEffect(() => { if (open) dialog.current?.showModal() }, [open])
  if (!sheet) return null
  const name = docName(a, sheet.doc)
  const moved = sheet.citations.some((c) => c.corrected_from_page !== null)

  return (
    <figure className="min-w-0">
      <figcaption className="mb-2 flex items-end justify-between gap-3">
        <div className="min-w-0">
          <div className="font-semibold">{title}</div>
          <div className="truncate text-[0.95rem] text-soft" title={name}>Page {sheet.page}, {name}</div>
        </div>
        <button type="button" onClick={() => setOpen(true)} className="btn btn-quiet min-h-9 shrink-0 px-2.5 text-[0.95rem]">
          <Maximize2 size={15} aria-hidden />Full page
        </button>
      </figcaption>
      {sheets.length > 1 && (
        <div className="mb-2 flex flex-wrap gap-1.5">
          {sheets.map((s, i) => (
            <button key={`${s.doc}:${s.page}`} type="button" aria-pressed={s === sheet} onClick={() => setIndex(i)}
              className={`rounded-control border px-2.5 py-1 text-[0.95rem] ${s === sheet ? 'border-stamp bg-stamp-tint font-semibold text-stamp-deep' : 'border-line bg-paper text-soft hover:border-stamp'}`}>
              {sheets.every((x) => x.doc === s.doc) ? `Page ${s.page}` : `${docName(a, s.doc).replace(/\.pdf$/i, '').slice(0, 22)}, p. ${s.page}`}
            </button>
          ))}
        </div>
      )}
      <div tabIndex={0} role="group" aria-label={`${name}, page ${sheet.page}`} className="h-72 overflow-auto [scrollbar-width:none] overscroll-contain rounded-control border border-line bg-paper">
        <Page key={`${sheet.doc}:${sheet.page}`} a={a} sheet={sheet} zoomed />
      </div>
      <p className="mt-2 text-[0.95rem] text-soft">
        <span className="sr-only">Highlighted text: {sheet.citations.map((c) => c.quote).join('; ')}</span>
        {moved ? 'The agent cited the wrong page. The verifier found this exact text here.' : 'Highlighted text was checked word for word against this page.'}
      </p>
      {open && (
        <dialog ref={dialog} onClose={() => setOpen(false)} onClick={(e) => e.target === dialog.current && dialog.current.close()} aria-label={`${name}, page ${sheet.page}`}
          className="m-auto max-h-[94dvh] w-[min(94vw,900px)] overflow-hidden rounded-panel border border-line bg-paper p-0 backdrop:bg-ink/60">
          <div className="flex items-center justify-between gap-4 border-b border-line px-4 py-2.5">
            <span className="truncate font-semibold">{name}, page {sheet.page}</span>
            <button type="button" onClick={() => dialog.current?.close()} className="btn btn-quiet min-h-9 px-2.5" aria-label="Close"><X size={18} aria-hidden /></button>
          </div>
          <div className="max-h-[calc(94dvh-3.6rem)] overflow-y-auto"><Page a={a} sheet={sheet} /></div>
        </dialog>
      )}
    </figure>
  )
}

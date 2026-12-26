import { Maximize2, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { pageUrl } from '../api'
import { docName } from '../lib'
import type { Analysis, Box, Citation } from '../types'

interface Sheet { doc: string; page: number; citations: Citation[] }
/** A part of a page, in shares of the page's width and height. */
interface Area { x: number; y: number; w: number; h: number }

const WHOLE: Area = { x: 0, y: 0, w: 1, h: 1 }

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

const boxesOf = (sheet: Sheet) => sheet.citations.flatMap((c) => c.boxes)

/**
 * A quotation is one run of text, but a PDF can place part of that run in the page's header or footer.
 * Such far-off pieces stay marked on the full page. The excerpt follows the main piece.
 */
export function mainBoxes(boxes: Box[]): Box[] {
  const groups: Box[][] = []
  for (const b of [...boxes].sort((p, q) => p.y - q.y)) {
    const last = groups.at(-1)
    if (last && b.y - Math.max(...last.map((x) => x.y + x.h)) < 0.12) last.push(b)
    else groups.push([b])
  }
  const width = (g: Box[]) => g.reduce((sum, b) => sum + b.w, 0)
  return groups.sort((p, q) => width(q) - width(p))[0] ?? []
}
const focusOf = (sheet: Sheet) => sheet.citations.flatMap((c) => mainBoxes(c.boxes))

/** The lines around the marked text, across the full text column, so that the words are large enough to read. `least` is the smallest height. */
export function areaAround(boxes: Box[], least = 0): Area {
  if (!boxes.length) return { x: 0, y: 0, w: 1, h: 0.4 }
  const x = Math.max(0, Math.min(0.07, ...boxes.map((b) => b.x - 0.02)))
  const right = Math.min(1, Math.max(0.94, ...boxes.map((b) => b.x + b.w + 0.02)))
  const y = Math.max(0, Math.min(...boxes.map((b) => b.y)) - 0.036)
  const bottom = Math.min(1, Math.max(y + least, ...boxes.map((b) => b.y + b.h + 0.036)))
  return { x, y, w: right - x, h: bottom - y }
}

/** Moves the upper and lower edge of an area to the emptiest nearby row of the page, so that no line of text is cut in half. */
function snap(image: HTMLImageElement, area: Area, boxes: Box[]): Area {
  const rows = Math.round(image.naturalHeight / 2)
  const canvas = Object.assign(document.createElement('canvas'), { width: 120, height: rows })
  const pen = canvas.getContext('2d', { willReadFrequently: true })
  if (!pen || !rows || !boxes.length) return area
  pen.drawImage(image, 0, 0, 120, rows)
  const pixels = pen.getImageData(0, 0, 120, rows).data
  const ink = Array.from({ length: rows }, (_, y) => {
    let sum = 0
    for (let i = y * 480; i < (y + 1) * 480; i += 4) sum += 255 - pixels[i]
    return sum
  })
  const reach = Math.round(rows * 0.015)
  const air = Math.round(rows * 0.005)
  function edge(from: number, inward: 1 | -1, stop: number) {
    let best = from
    for (let y = from - reach * inward; (stop - y) * inward > air; y += inward) {
      if (y < 0 || y >= rows) continue
      if ((y - from) * inward > reach) break
      if (ink[y] <= ink[best]) best = y
    }
    while ((stop - best) * inward > air * 2 && ink[best + inward] <= 120) best += inward // skip empty paper
    return Math.min(rows, Math.max(0, best - (ink[best] <= 120 ? air * inward : 0)))
  }
  const top = edge(Math.round(area.y * rows), 1, Math.floor(Math.min(...boxes.map((b) => b.y)) * rows)) / rows
  const bottom = edge(Math.min(rows - 1, Math.round((area.y + area.h) * rows)), -1, Math.ceil(Math.max(...boxes.map((b) => b.y + b.h)) * rows)) / rows
  return { ...area, y: top, h: bottom - top }
}

const share = (n: number) => `${n * 100}%`

/** Draws one area of the real page image with the verified quotations marked on it. */
function Page({ a, sheet, area, onLoaded }: { a: Analysis; sheet: Sheet; area: Area; onLoaded?: (image: HTMLImageElement) => void }) {
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading')
  const size = a.documents.find((d) => d.id === sheet.doc)?.pages[sheet.page - 1] ?? { width: 210, height: 297 }
  return (
    <div className="relative overflow-hidden bg-paper" style={{ aspectRatio: `${size.width * area.w} / ${size.height * area.h}` }}>
      {state === 'loading' && <div className="pulse absolute inset-0 bg-desk" role="status" aria-label="Loading the page" />}
      {state === 'failed' && <p className="p-6 text-soft">This page image could not be loaded. Reload to try again.</p>}
      <img src={pageUrl(a.id, sheet.doc, sheet.page)} alt={`${docName(a, sheet.doc)}, page ${sheet.page}`}
        onLoad={(e) => { onLoaded?.(e.currentTarget); setState('ready') }} onError={() => setState('failed')}
        className={`absolute max-w-none ${state === 'ready' ? '' : 'invisible'}`}
        style={{ width: share(1 / area.w), height: share(1 / area.h), left: share(-area.x / area.w), top: share(-area.y / area.h) }} />
      {state === 'ready' && boxesOf(sheet).map((b, i) => (
        <span key={i} aria-hidden className="stroke absolute rounded-[2px] bg-mark mix-blend-multiply"
          style={{ left: share((b.x - area.x) / area.w), top: share((b.y - area.y) / area.h), width: share(b.w / area.w), height: share(b.h / area.h), animationDelay: `${Math.min(i, 6) * 90}ms` }} />
      ))}
    </div>
  )
}

/** Shows quotations marked on the page they came from, cut to the lines around them. The page reference opens the full page. */
export function PageProof({ a, citations, title, least }: { a: Analysis; citations: Citation[]; title: string; least?: number }) {
  // Callers build the list anew on each render. Only new quotations may reset the crop and the scroll position.
  const same = citations.map((c) => `${c.document_id}:${c.page}:${c.quote}`).join('|')
  const sheets = useMemo(() => toSheets(citations), [same])
  const [index, setIndex] = useState(0)
  const [open, setOpen] = useState(false)
  const view = useRef<HTMLDivElement>(null)
  const sheet = sheets[Math.min(index, sheets.length - 1)]
  const rough = useMemo(() => areaAround(sheet ? focusOf(sheet) : [], least), [sheet, least])
  const [exact, setExact] = useState<{ sheet: Sheet; area: Area } | null>(null)
  const area = exact?.sheet === sheet ? exact.area : rough
  const [scrolls, setScrolls] = useState(false)

  useEffect(() => { // on a phone the excerpt is wider than the screen, so it starts at the marked words
    const el = view.current
    if (!el || !sheet) return
    const place = () => setScrolls(el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1)
    const left = Math.min(...focusOf(sheet).map((b) => b.x), 1)
    el.scrollLeft = Math.max(0, ((left - area.x - 0.02) / area.w) * el.scrollWidth)
    place()
    addEventListener('resize', place)
    return () => removeEventListener('resize', place)
  }, [sheet, area])

  if (!sheet) return null
  const name = docName(a, sheet.doc)
  const moved = sheet.citations.some((c) => c.corrected_from_page !== null)
  const sameFile = sheets.every((s) => s.doc === sheet.doc)

  return (
    <section className="border-t border-line pb-4 pt-3" aria-label={title}>
      <div className="flex flex-wrap items-center justify-between gap-x-4 px-4 sm:px-6">
        <h3 className="text-lg font-semibold">{title}</h3>
        <button type="button" onClick={() => setOpen(true)} aria-label={`Open page ${sheet.page} of ${name} in full`}
          className="inline-flex min-h-11 min-w-0 max-w-full items-center gap-2 font-semibold text-stamp underline decoration-1 underline-offset-3 hover:text-stamp-deep hover:decoration-2">
          <span className="shrink-0">Page {sheet.page}</span><span className="truncate font-normal">{name}</span><Maximize2 size={15} className="shrink-0" aria-hidden />
        </button>
      </div>
      {sheets.length > 1 && (
        <div className="mb-2 flex flex-wrap gap-2 px-4 sm:px-6" role="group" aria-label="Pages with evidence">
          {sheets.map((s, i) => (
            <button key={`${s.doc}:${s.page}`} type="button" aria-pressed={s === sheet} onClick={() => setIndex(i)}
              className={`min-h-11 rounded-control border px-3.5 sm:min-h-9 ${s === sheet ? 'border-stamp bg-stamp-tint font-semibold text-stamp-deep' : 'border-line bg-paper text-soft hover:border-stamp hover:text-stamp'}`}>
              {sameFile ? `Page ${s.page}` : `${docName(a, s.doc).replace(/\.pdf$/i, '').slice(0, 24)}, page ${s.page}`}
            </button>
          ))}
        </div>
      )}
      <ul className="mb-2 space-y-1.5 px-4 sm:sr-only">
        {sheet.citations.map((c, i) => <li key={i}><mark className="box-decoration-clone bg-mark px-1 text-ink">{c.quote}</mark></li>)}
      </ul>
      <div ref={view} {...(scrolls ? { tabIndex: 0, role: 'group', 'aria-label': `Page ${sheet.page} of ${name}, scrolls` } : {})}
        className="max-h-[26rem] overflow-auto overscroll-x-contain px-2 [scrollbar-width:thin] sm:px-4">
        <div className="min-w-[35rem]"><Page key={`${sheet.doc}:${sheet.page}`} a={a} sheet={sheet} area={area} onLoaded={(image) => setExact({ sheet, area: snap(image, rough, focusOf(sheet)) })} /></div>
      </div>
      {moved && <p className="mt-2 px-4 text-soft sm:px-6">The agent cited the wrong page. The verifier found this exact text here.</p>}
      {open && <FullPage a={a} sheet={sheet} name={name} onClose={() => setOpen(false)} />}
    </section>
  )
}

function FullPage({ a, sheet, name, onClose }: { a: Analysis; sheet: Sheet; name: string; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const scroller = useRef<HTMLDivElement>(null)
  useEffect(() => {
    dialog.current?.showModal()
    const el = scroller.current
    const top = Math.min(...focusOf(sheet).map((b) => b.y))
    if (el && Number.isFinite(top)) el.scrollTop = Math.max(0, top * el.scrollHeight - el.clientHeight / 3)
  }, [sheet])
  return (
    <dialog ref={dialog} onClose={onClose} onClick={(e) => e.target === dialog.current && dialog.current.close()} aria-label={`${name}, page ${sheet.page}`}
      className="m-auto max-h-[94dvh] w-[min(96vw,900px)] overflow-hidden rounded-panel border border-line bg-paper p-0 backdrop:bg-ink/60">
      <div className="flex items-center justify-between gap-4 border-b border-line px-4 py-2">
        <h2 className="flex min-w-0 gap-2"><span className="shrink-0 font-semibold">Page {sheet.page}</span><span className="truncate text-soft">{name}</span></h2>
        <button type="button" onClick={() => dialog.current?.close()} className="btn btn-quiet shrink-0 px-3"><X size={18} aria-hidden />Close</button>
      </div>
      <div ref={scroller} tabIndex={0} role="group" aria-label="The full page" className="max-h-[calc(94dvh-3.9rem)] overflow-y-auto focus-visible:-outline-offset-2"><Page a={a} sheet={sheet} area={WHOLE} /></div>
    </dialog>
  )
}

/** Loads the pages of the next clause early, so that moving through the list feels instant. */
export function preload(a: Analysis, citations: Citation[]) {
  for (const s of toSheets(citations).slice(0, 3)) new Image().src = pageUrl(a.id, s.doc, s.page)
}

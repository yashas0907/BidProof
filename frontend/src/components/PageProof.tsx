import { ArrowLeft, ArrowRight, CircleCheck, Maximize2, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { pageUrl } from '../api'
import { docName } from '../lib'
import type { Analysis, Box, Citation } from '../types'
import { moved as remeasure } from './Ties'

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
const leftOf = (sheet: Sheet) => Math.min(...focusOf(sheet).map((b) => b.x), 0.1)

/** The marked text across the full text column, with some `air` above and below it, in shares of the page. */
export function areaAround(boxes: Box[], air = 0.036): Area {
  if (!boxes.length) return { x: 0, y: 0, w: 1, h: 0.4 }
  const x = Math.max(0, Math.min(0.07, ...boxes.map((b) => b.x - 0.02)))
  const right = Math.min(1, Math.max(0.94, ...boxes.map((b) => b.x + b.w + 0.02)))
  const y = Math.max(0, Math.min(...boxes.map((b) => b.y)) - air)
  const bottom = Math.min(1, Math.max(...boxes.map((b) => b.y + b.h)) + air)
  return { x, y, w: right - x, h: bottom - y }
}

/**
 * Fits an area to what is printed there: the upper and lower edge move to the emptiest nearby row, so that no line of text is
 * cut in half, and the sides close in on the text column, so that the words are as large as they can be.
 */
function snap(image: HTMLImageElement, area: Area, boxes: Box[]): Area {
  const [cols, rows] = [320, Math.round(image.naturalHeight / 2)]
  const canvas = Object.assign(document.createElement('canvas'), { width: cols, height: rows })
  const pen = canvas.getContext('2d', { willReadFrequently: true })
  if (!pen || !rows || !boxes.length) return area
  pen.imageSmoothingQuality = 'high' // the default skips pixels, and with them the thin tails of letters
  pen.drawImage(image, 0, 0, cols, rows)
  const pixels = pen.getImageData(0, 0, cols, rows).data
  const dark = (x: number, y: number) => 255 - pixels[(y * cols + x) * 4]
  const ink = Array.from({ length: rows }, (_, y) => { let sum = 0; for (let x = 0; x < cols; x++) sum += dark(x, y); return sum })
  const blank = 8 // the tail of a letter from the line above is not empty paper
  const reach = Math.round(rows * 0.015)
  const air = Math.round(rows * 0.005)
  function edge(from: number, inward: 1 | -1, stop: number) {
    let best = from
    for (let y = from - reach * inward; (stop - y) * inward > air; y += inward) {
      if (y < 0 || y >= rows) continue
      if ((y - from) * inward > reach) break
      if (ink[y] <= ink[best]) best = y
    }
    while ((stop - best) * inward > air * 2 && ink[best + inward] <= blank) best += inward // skip empty paper
    for (let i = 0; i < air && ink[best - inward * 3] <= blank; i++) best -= inward // leave some air, but stop short of the next line
    return Math.min(rows, Math.max(0, best))
  }
  const top = edge(Math.round(area.y * rows), 1, Math.floor(Math.min(...boxes.map((b) => b.y)) * rows))
  const bottom = edge(Math.min(rows - 1, Math.round((area.y + area.h) * rows)), -1, Math.ceil(Math.max(...boxes.map((b) => b.y + b.h)) * rows))
  const printed = Array.from({ length: cols }, (_, x) => { for (let y = top; y < bottom; y++) if (dark(x, y) > 60) return true; return false })
  const left = Math.min(printed.indexOf(true) / cols, ...boxes.map((b) => b.x)) - 0.022
  const right = Math.max((printed.lastIndexOf(true) + 1) / cols, ...boxes.map((b) => b.x + b.w)) + 0.022
  const x = Math.max(0, left)
  return { x, y: top / rows, w: Math.min(1, right) - x, h: (bottom - top) / rows }
}

/** Rows of a table are short lines. A paragraph has at least one line that runs across the page. */
const isTable = (quote: string) => quote.includes('\n') && quote.split('\n').every((line) => line.length < 62)

const share = (n: number) => `${n * 100}%`

/** Draws one area of the real page image with the verified quotations marked on it. */
function Page({ a, sheet, area, onLoaded }: { a: Analysis; sheet: Sheet; area: Area; onLoaded?: (image: HTMLImageElement) => void }) {
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading')
  useEffect(remeasure, [state, area])
  const size = a.documents.find((d) => d.id === sheet.doc)?.pages[sheet.page - 1] ?? { width: 210, height: 297 }
  return (
    <div className="relative overflow-hidden" style={state === 'failed' ? undefined : { aspectRatio: `${size.width * area.w} / ${size.height * area.h}` }}>
      {state === 'loading' && <div className="pulse absolute inset-0 bg-paper" role="status" aria-label="Loading the page" />}
      {state === 'failed' && <p className="max-w-[18rem] py-5 text-soft" style={{ marginLeft: share(Math.min(0.35, Math.max(0.03, (leftOf(sheet) - area.x) / area.w))) }}>This page image could not be loaded. Reload to try again.</p>}
      <img src={pageUrl(a.id, sheet.doc, sheet.page)} alt={`${docName(a, sheet.doc)}, page ${sheet.page}`}
        onLoad={(e) => { onLoaded?.(e.currentTarget); setState('ready') }} onError={() => setState('failed')}
        className={`absolute max-w-none mix-blend-multiply ${state === 'ready' ? '' : 'invisible'}`}
        style={{ width: share(1 / area.w), height: share(1 / area.h), left: share(-area.x / area.w), top: share(-area.y / area.h) }} />
      {state === 'ready' && boxesOf(sheet).map((b, i) => (
        <span key={i} aria-hidden className="stroke chisel ink-mark absolute mix-blend-multiply"
          style={{ left: share((b.x - area.x) / area.w), top: share((b.y - area.y) / area.h), width: share(b.w / area.w), height: share(b.h / area.h), animationDelay: `${Math.min(i, 6) * 90}ms` }} />
      ))}
    </div>
  )
}

/**
 * Quotations large enough to read, and below them the place on the real page where the check found the same words.
 * The lines start at the large words, so that they never cross the text of a document.
 */
export function PageProof({ a, citations, title, air, tie }: { a: Analysis; citations: Citation[]; title: string; air?: number; tie: string }) {
  // Callers build the list anew on each render. Only new quotations may reset the crop and the scroll position.
  const same = citations.map((c) => `${c.document_id}:${c.page}:${c.quote}`).join('|')
  const sheets = useMemo(() => toSheets(citations), [same])
  const [index, setIndex] = useState(0)
  const [open, setOpen] = useState(false)
  const view = useRef<HTMLDivElement>(null)
  const sheet = sheets[Math.min(index, sheets.length - 1)]
  const rough = useMemo(() => areaAround(sheet ? focusOf(sheet) : [], air), [sheet, air])
  const [exact, setExact] = useState<{ sheet: Sheet; area: Area } | null>(null)
  const area = exact?.sheet === sheet ? exact.area : rough
  const [scrolls, setScrolls] = useState(false)

  useEffect(() => { // on a phone the excerpt is wider than the screen, so it starts at the marked words
    const el = view.current
    if (!el || !sheet) return
    const place = () => setScrolls(el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1)
    el.scrollLeft = Math.max(0, ((leftOf(sheet) - area.x - 0.02) / area.w) * el.scrollWidth)
    place()
    addEventListener('resize', place)
    return () => removeEventListener('resize', place)
  }, [sheet, area])

  if (!sheet) return null
  const name = docName(a, sheet.doc)
  const wrongPage = sheet.citations.some((c) => c.corrected_from_page !== null)
  const pages = a.documents.find((d) => d.id === sheet.doc)?.pages.length ?? 1
  const sameFile = sheets.every((s) => s.doc === sheet.doc)

  return (
    <section className={`sheet @container pb-2 ${pages > 1 ? 'stack' : 'shadow-sheet'}`} aria-label={title}>
      <div className="flex flex-wrap items-center justify-between gap-x-6 px-4 pt-1 sm:px-5 @[30rem]:flex-nowrap">
        <h2 className="shrink-0 pt-1.5 text-[1.05rem] font-[700] @[30rem]:pt-0">{title}</h2>
        <p className="flex min-h-11 min-w-0 items-center gap-1.5 text-[0.95rem] text-soft max-sm:-mb-1">
          <CircleCheck size={17} strokeWidth={2.4} className="shrink-0 text-ok" aria-hidden /><span className="shrink-0">Word for word on</span>
          <button type="button" onClick={() => setOpen(true)} aria-label={`Open page ${sheet.page} of ${name} in full`} className="link inline-flex min-h-11 min-w-0 items-center gap-1">
            <span className="shrink-0">page {sheet.page}</span><span className="truncate font-normal">of {name.replace(/\.pdf$/i, '')}</span><Maximize2 size={14} className="ml-0.5 shrink-0" aria-hidden />
          </button>
        </p>
      </div>
      {sheets.length > 1 && (
        <div className="mb-3 mt-1 flex flex-wrap gap-2 px-4 sm:px-5" role="group" aria-label="Pages with evidence">
          {sheets.map((s, i) => (
            <button key={`${s.doc}:${s.page}`} type="button" aria-pressed={s === sheet} onClick={() => setIndex(i)}
              className={`min-h-11 rounded-control border px-3.5 pointer-fine:min-h-9 ${s === sheet ? 'border-press bg-press-tint font-[660] text-press-deep' : 'border-line text-soft hover:border-press hover:text-press'}`}>
              {sameFile ? `Page ${s.page}` : `${docName(a, s.doc).replace(/\.pdf$/i, '').slice(0, 24)}, page ${s.page}`}
            </button>
          ))}
        </div>
      )}
      <ul className={`doc mb-3 mt-0.5 space-y-1 short:mb-1.5 px-4 leading-[1.42] sm:px-5 ${sheet.citations.some((c) => c.quote.length > 150) ? 'text-[1.16rem]' : 'text-[1.28rem]'}`}>
        {sheet.citations.map((c, i) => <li key={i} className={isTable(c.quote) ? 'whitespace-pre-line' : ''}><mark data-tie={`${tie}-${i}`} data-lines className="ink-mark box-decoration-clone px-1 py-px text-ink">{c.quote}</mark></li>)}
      </ul>
      <div ref={view} {...(scrolls ? { tabIndex: 0, role: 'group', 'aria-label': `Page ${sheet.page} of ${name}, scrolls` } : {})}
        className="max-h-[19rem] overflow-auto overscroll-x-contain px-1 [scrollbar-width:thin] sm:px-1.5">
        <div className="min-w-[31rem] cursor-zoom-in sm:min-w-0" onClick={() => setOpen(true)}><Page key={`${sheet.doc}:${sheet.page}`} a={a} sheet={sheet} area={area} onLoaded={(image) => setExact({ sheet, area: snap(image, rough, focusOf(sheet)) })} /></div>
      </div>
      {wrongPage && <p className="mt-2 px-4 text-soft sm:px-5">Gemini cited the wrong page. The check found this exact text here.</p>}
      {open && <FullPage a={a} doc={sheet.doc} page={sheet.page} citations={sheet.citations} onClose={() => setOpen(false)} />}
    </section>
  )
}

/** A link to one verified quotation on its page. */
export function PageLink({ a, c }: { a: Analysis; c: Citation }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="min-h-6 text-left underline [overflow-wrap:anywhere] hover:text-white">page {c.page} of {docName(a, c.document_id)}</button>
      {open && <FullPage a={a} doc={c.document_id} page={c.page} citations={[c]} onClose={() => setOpen(false)} />}
    </>
  )
}

/** One page in full, with any verified quotations marked. */
export function FullPage({ a, doc, page, citations = [], onClose }: { a: Analysis; doc: string; page: number; citations?: Citation[]; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const [at, setAt] = useState(page)
  const sheet = useMemo<Sheet>(() => ({ doc, page: at, citations: at === page ? citations : [] }), [doc, at])
  const name = docName(a, doc)
  const count = a.documents.find((d) => d.id === doc)?.pages.length ?? 1
  useEffect(() => { dialog.current?.showModal() }, [])
  useEffect(() => {
    const el = scroller.current
    const top = Math.min(...focusOf(sheet).map((b) => b.y))
    if (!el) return
    el.scrollTop = Number.isFinite(top) ? Math.max(0, top * el.scrollHeight - el.clientHeight / 3) : 0
    el.scrollLeft = (leftOf(sheet) - 0.03) * el.scrollWidth // on a phone the page is wider than the screen, so that it can be read
  }, [sheet])
  const turn = (by: number, label: string, icon: React.ReactNode) => (
    <button type="button" onClick={() => setAt(at + by)} disabled={at + by < 1 || at + by > count} aria-label={label} className="btn btn-quiet size-11 shrink-0 p-0">{icon}</button>
  )
  return (
    <dialog ref={dialog} onClose={onClose} onClick={(e) => e.target === dialog.current && dialog.current.close()} aria-label={`${name}, page ${at}`}
      className="m-auto max-h-[94dvh] w-[min(96vw,56rem)] overflow-hidden sheet p-0 shadow-sheet backdrop:bg-desk-deep/75">
      <div className="flex items-center justify-between gap-3 border-b border-line px-3 py-2 sm:px-4">
        <h2 className="flex min-w-0 flex-1 gap-2"><span className="truncate font-[660]">{name}</span><span className="shrink-0 text-soft">page {at} of {count}</span></h2>
        {count > 1 && <>{turn(-1, 'Previous page', <ArrowLeft size={18} aria-hidden />)}{turn(1, 'Next page', <ArrowRight size={18} aria-hidden />)}</>}
        <button type="button" onClick={() => dialog.current?.close()} className="btn btn-quiet shrink-0 px-3"><X size={18} aria-hidden />Close</button>
      </div>
      <div ref={scroller} tabIndex={0} role="group" aria-label="The full page" className="max-h-[calc(94dvh-3.9rem)] overflow-auto focus-visible:-outline-offset-2"><div className="min-w-[40rem] sm:min-w-0"><Page key={at} a={a} sheet={sheet} area={WHOLE} /></div></div>
    </dialog>
  )
}

/** Loads the pages of the next clause early, so that moving through the list feels instant. */
export function preload(a: Analysis, citations: Citation[]) {
  for (const s of toSheets(citations).slice(0, 3)) new Image().src = pageUrl(a.id, s.doc, s.page)
}

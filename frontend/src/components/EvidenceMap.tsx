import { ChevronDown, Gavel } from 'lucide-react'
import { type ReactNode, useMemo, useState } from 'react'
import { pageUrl } from '../api'
import { byUrgency, clauseNo, evidenceOf, plural, STATUS_LABEL } from '../lib'
import type { Analysis, Citation, Doc, Evidence, Status } from '../types'
import { FullPage } from './PageProof'
import { LINE, LOOK, StatusIcon, StatusTag } from './Status'
import { bend, sweep, type Tie, Ties } from './Ties'

type Row = ReturnType<typeof byUrgency>[number]
const papersOf = (a: Analysis, row: Row) => [...new Set(evidenceOf(a, row.finding).map((e) => e.document_id))]
const bare = (d: Doc) => d.filename.replace(/\.pdf$/i, '')

/**
 * The words that decided a clause, taken from the verified quotations: the facts, or the number of the paper if it had to be
 * there and nothing more. A quotation of several lines is cut to the line that tells most, and never changed.
 */
export function decidingWords(items: Evidence[]): string[] {
  const proof = items.filter((e) => e.citation.verified)
  const facts = proof.filter((e) => e.kind !== 'identity')
  return (facts.length ? facts : proof).map((e) => {
    const lines = e.citation.quote.split(/\r?\n/).filter((l) => l.trim())
    return (e.kind === 'identity' ? lines.at(-1) : lines[0]) ?? ''
  })
}

/** A page to open in full, with its verified quotations. */
interface Opened { doc: string; page: number; citations?: Citation[] }

/** The line of a status: yellow holds, a cross is a refusal by the rule, a broken line is open. */
const lineOf = (status: Status) => ({ color: LINE[status], width: status === 'supported' ? 5 : 3.5, dashed: status !== 'supported' && status !== 'not_met', cut: status === 'not_met' })

/** More proven clauses than this are folded away, so that a long tender opens with its problems. */
const FOLD = 8
const KINDS: [Status, string][] = [['not_met', 'refused by a rule'], ['missing_evidence', 'nothing found'], ['needs_review', 'for a person'], ['pending', 'not assessed'], ['supported', 'proof holds']]

/**
 * Every clause with the papers that belong to it on the same level, joined by the line that tells how it ended. Lines never
 * cross, however many clauses there are. The key above the map is also its filter.
 */
export function EvidenceMap({ a, title, onOpen }: { a: Analysis; title: ReactNode; onOpen: (id: string) => void }) {
  const rows = useMemo(() => byUrgency(a), [a])
  const [only, setOnly] = useState<Status | null>(null)
  const [all, setAll] = useState(false)
  const [page, setPage] = useState<Opened | null>(null)
  const shown = rows.filter((r) => !only || r.finding.status === only)
  const [open, proven, desirable] = [
    shown.filter((r) => r.requirement.mandatory && r.finding.status !== 'supported'),
    shown.filter((r) => r.requirement.mandatory && r.finding.status === 'supported'), shown.filter((r) => !r.requirement.mandatory),
  ]
  const folded = proven.length > FOLD && !all && !only
  const groups: [string, Row[]][] = [[`${open.length} ${open.length === 1 ? 'stands' : 'stand'} in the way`, open], [`${proven.length} proven`, folded ? [] : proven], ['Desirable, not mandatory', desirable]]
  const visible = groups.flatMap(([, list]) => list)
  const vendor = a.documents.filter((d) => d.role === 'vendor')
  const used = new Set(rows.flatMap((r) => papersOf(a, r)))
  const spare = vendor.filter((d) => !used.has(d.id))

  const ties = visible.flatMap((r, i): Tie[] => {
    const look = { ...lineOf(r.finding.status), delay: 80 + Math.min(i, 12) * 40 }
    const from = `row-${r.requirement.id}`
    const targets = papersOf(a, r)
    if (!targets.length) return [{ ...look, id: `${from}:none`, path: (at) => { const [s, e] = [at(from), at(`${from}:none`)]; return s && e ? bend([[s.right, s.y], [e.left - 12, s.y]]) : null } }]
    return targets.map((d) => ({ ...look, id: `${from}:${d}`, path: (at) => { const [s, e] = [at(from), at(`${from}:${d}`)]; return s && e ? sweep([s.right, s.y], [e.left - 1, Math.abs(e.y - s.y) < 6 ? s.y : e.y]) : null } }))
  })

  return (
    <div className="relative isolate">
      <Ties ties={ties} />
      <div className="mb-8 flex flex-wrap items-end justify-between gap-x-10 gap-y-4">
        {title}
        <div role="group" aria-label="Show only clauses where" className="flex flex-wrap gap-1.5">
          {KINDS.map(([status, words]) => {
            const n = rows.filter((r) => r.finding.status === status).length
            return n > 0 && (
              <button key={status} type="button" aria-pressed={only === status} onClick={() => setOnly(only === status ? null : status)}
                className={`flex min-h-11 items-center gap-1.5 rounded-control border px-2.5 transition-colors sm:gap-2 sm:px-3 ${only === status ? 'border-white bg-white/15 text-white' : 'border-desk-line text-desk-soft hover:border-white hover:text-white'}`}>
                <Sign status={status} /><span><strong className="font-[700] text-white">{n}</strong> {words}</span>
              </button>
            )
          })}
        </div>
      </div>
      {groups.map(([label, list], g) => (list.length > 0 || (g === 1 && folded)) && (
        <section key={g} className="mt-8 first-of-type:mt-0" aria-label={label}>
          <h3 className="heading mb-3 text-[1.35rem]">{label}</h3>
          {g === 1 && folded && <button type="button" onClick={() => setAll(true)} className="btn btn-ghost"><ChevronDown size={18} aria-hidden />Show all {proven.length} proven clauses</button>}
          {list.length > 0 && <ul className={g === 1 ? 'divide-y divide-desk-line/60 border-y border-desk-line/60' : 'space-y-2'}>
            {list.map((row) => (
              <li key={row.requirement.id} className="grid items-center md:grid-cols-[minmax(0,1.6fr)_minmax(3.5rem,0.36fr)_minmax(0,1.15fr)]">
                <Slip a={a} row={row} quiet={g === 1} onOpen={onOpen} />
                <div className={`flex-col gap-1.5 max-md:hidden md:col-start-3 md:flex ${g === 1 ? 'min-h-18 justify-center' : 'py-1.5'}`}>
                  {papersOf(a, row).map((id) => <Paper key={id} a={a} row={row} d={vendor.find((d) => d.id === id)} onOpen={setPage} />)}
                  {!papersOf(a, row).length && <p data-tie={`row-${row.requirement.id}:none`} className={LOOK[row.finding.status].lit}>No paper proves it</p>}
                </div>
              </li>
            ))}
          </ul>}
        </section>
      ))}
      {!only && spare.length > 0 && (
        <p className="mt-6 text-desk-soft">Not needed by any clause: {spare.map((d, i) => <span key={d.id}>{i > 0 && ', '}<button type="button" onClick={() => setPage({ doc: d.id, page: 1 })} className="underline hover:text-white">{bare(d)}</button></span>)}.</p>
      )}
      {page && <FullPage a={a} {...page} onClose={() => setPage(null)} />}
    </div>
  )
}

/** The line of a status in small, for the key. */
function Sign({ status }: { status: Status }) {
  return (
    <svg aria-hidden viewBox="0 0 30 14" fill="none" stroke={LINE[status]} strokeWidth={status === 'supported' ? 5 : 3} className="w-[22px] shrink-0 sm:w-[30px]">
      {status === 'not_met' ? <><path d="M0 7h8m14 0h8M12.500 4.500l5 5m0-5l-5 5" strokeWidth="2.5" /><circle cx="15" cy="7" r="5.800" strokeWidth="2.2" /></> : <path d="M0 7h30" strokeDasharray={status === 'supported' ? undefined : '6 6'} />}
    </svg>
  )
}

/** The end of a line: the words that decided the clause, and the paper they stand in. A press opens that page with the words marked. */
function Paper({ a, row, d, live = false, onOpen }: { a: Analysis; row: Row; d?: Doc; live?: boolean; onOpen: (page: Opened) => void }) {
  if (!d) return null
  const items = evidenceOf(a, row.finding).filter((e) => e.document_id === d.id)
  const words = decidingWords(items)
  const page = (items.find((e) => e.citation.verified && e.kind !== 'identity') ?? items[0]).citation.page
  const most = live ? 1 : 3 // during a run every clause keeps to one line, so that the list stands still
  return (
    <button type="button" onClick={() => onOpen({ doc: d.id, page, citations: items.map((e) => e.citation).filter((c) => c.verified && c.page === page) })}
      className={`group relative flex w-full flex-col items-start text-left ${live ? 'lay' : 'pt-[1.3rem]'}`}>
      <span data-tie={`row-${row.requirement.id}:${d.id}`} className="flex max-w-full flex-col items-start gap-[3px]">{words.slice(0, most).map((w, i) => <Mark key={i}>{w}</Mark>)}</span>
      <span className={`mt-0.5 flex max-w-full px-2 text-[0.95rem] leading-[1.2rem] text-desk-soft group-hover:text-white ${live ? 'absolute left-0 top-full' : ''}`}>
        {words.length > most && <span className="shrink-0">+{words.length - most} more in&nbsp;</span>}<span className="truncate group-hover:underline">{bare(d)}</span><span className="shrink-0">, {pagesOf(items)}</span>
      </span>
    </button>
  )
}

const pagesOf = (items: Evidence[]) => { const pages = [...new Set(items.map((e) => e.citation.page))]; return `${pages.length > 1 ? 'pages' : 'page'} ${pages.join(', ')}` }

/** Marked words on one line. Where they are too long, a number at the end stays, because it is what people compare. */
function Mark({ children }: { children: string }) {
  const [, start, end] = /^(.* )((?=\S*\d)\S{8,})$/s.exec(children) ?? [null, children, '']
  return <mark className="doc flex w-fit max-w-full whitespace-pre ink-mark px-2 py-px text-[1.12rem] leading-normal text-ink"><span className="overflow-hidden text-ellipsis">{start}</span>{end && <span className="shrink-0">{end}</span>}</mark>
}

/** A small picture of a real page. */
export function Thumb({ a, doc, page, className = '' }: { a: Analysis; doc: string; page: number; className?: string }) {
  return <img src={pageUrl(a.id, doc, page, true)} alt="" loading="lazy" width={52} height={74} className={`aspect-[210/297] h-auto shrink-0 rounded-[3px] bg-white object-cover object-top shadow-sheet ${className}`} />
}

/** One clause. A problem lies on the desk as a white slip and says why. A proven clause stays quiet. */
function Slip({ a, row, quiet, onOpen }: { a: Analysis; row: Row; quiet: boolean; onOpen: (id: string) => void }) {
  const { requirement: r, finding: f } = row
  const proof = evidenceOf(a, f)
  const file = proof[0] && a.documents.find((d) => d.id === proof[0].document_id)
  return (
    <button type="button" data-tie={`row-${r.id}`} onClick={() => onOpen(r.id)}
      className={`flex w-full items-center gap-3 text-left ${quiet ? 'group min-h-14 py-2 pr-3 sm:pr-4' : 'sheet px-3.5 py-3 shadow-slip transition-shadow hover:shadow-[0_0_0_3px_var(--color-desk),0_0_0_5px_#fff] sm:px-4'}`}>
      <span className="heading w-[3.4rem] shrink-0 text-[1.25rem]">{clauseNo(r)}</span>
      <span className="min-w-0 flex-1">
        <span className={`block font-[680] leading-snug ${quiet ? 'group-hover:underline' : ''}`}>{r.title}</span>
        {!quiet && <span className="mt-0.5 block leading-snug text-soft">{f.explanation || 'This clause was not assessed.'}</span>}
        {f.overruled && <span className={`mt-0.5 flex items-center gap-1.5 font-[660] ${quiet ? '' : LOOK[f.status].text}`}><Gavel size={16} className="shrink-0" aria-hidden />Gemini had accepted it. The rule overruled that.</span>}
        {file && (
          <span className={`mt-1.5 block text-[0.95rem] md:hidden ${quiet ? 'text-desk-soft' : 'text-soft'}`}>
            <span className="line-clamp-2"><mark className="doc box-decoration-clone ink-mark px-1.5 py-px text-[1.08rem] leading-normal text-ink">{decidingWords(proof)[0]}</mark></span>
            <span className="mt-0.5 block truncate">{proof.length > 1 && decidingWords(proof).length > 1 ? `+${decidingWords(proof).length - 1} more in ` : ''}{bare(file)}, {pagesOf(proof.filter((e) => e.document_id === file.id))}</span>
          </span>
        )}
      </span>
      {quiet ? <><StatusIcon status={f.status} size={21} plain /><span className="sr-only">{STATUS_LABEL[f.status]}</span></>
        : <><span className="shrink-0 max-lg:hidden"><StatusTag status={f.status} /></span><span className="shrink-0 lg:hidden"><StatusIcon status={f.status} size={23} /><span className="sr-only">{STATUS_LABEL[f.status]}</span></span></>}
    </button>
  )
}

/** The same map while the agent works. Each paper leaves the pile and lies down beside its clause at the moment it is matched. */
export function LiveMap({ a }: { a: Analysis }) {
  const [page, setPage] = useState<Opened | null>(null)
  const rows = a.requirements.map((requirement) => ({ requirement, finding: a.findings.find((f) => f.requirement_id === requirement.id)! })).filter((r) => r.finding)
  const vendor = a.documents.filter((d) => d.role === 'vendor')
  const used = new Set(rows.flatMap((r) => papersOf(a, r)))
  const waiting = vendor.filter((d) => !used.has(d.id))
  const ties = rows.filter((r) => r.finding.status !== 'pending').flatMap((r): Tie[] => {
    const [look, from] = [lineOf(r.finding.status), `row-${r.requirement.id}`]
    return (papersOf(a, r).length ? papersOf(a, r) : ['none']).map((d) => ({ ...look, id: `${from}:${d}:${r.finding.status}`, path: (at) => {
      const [s, e] = [at(from), at(`${from}:${d}`)]
      return s && e ? sweep([s.right, s.y], [e.left - (d === 'none' ? 10 : 1), Math.abs(e.y - s.y) < 6 ? s.y : e.y]) : null
    } }))
  })
  return (
    <div className="relative isolate">
      <Ties ties={ties} />
      <div className={`mb-3 ${LIVE}`}>
        <h2 className="heading text-[1.35rem]">{rows.filter((r) => r.finding.status !== 'pending').length} of {rows.length} clauses checked</h2>
        <div className="flex min-h-10 items-center gap-2.5 max-md:mt-1 md:col-start-3">
          {waiting.length > 0 && <span className="flex shrink-0 -space-x-4" aria-hidden>{waiting.slice(0, 5).map((d) => <Thumb key={d.id} a={a} doc={d.id} page={1} className="w-7 ring-1 ring-desk" />)}</span>}
          <p className="leading-tight text-desk-soft">{waiting.length ? `${plural(waiting.length, 'paper')} not matched` : 'Every paper is matched'}</p>
        </div>
      </div>
      <ul className="space-y-1.5" aria-label="Clauses">
        {rows.map((row) => {
          const { requirement: r, finding: f } = row
          const papers = papersOf(a, row).map((id) => vendor.find((d) => d.id === id)).filter((d) => d !== undefined)
          return (
            <li key={r.id} className={LIVE}>
              <div data-tie={`row-${r.id}`} className={`flex min-h-[3.1rem] items-center gap-3 rounded-sheet px-3 py-1.5 transition-colors ${f.status === 'pending' ? 'border border-desk-line text-white' : 'sheet shadow-slip'}`}>
                <span className="heading w-[3.4rem] shrink-0 text-[1.25rem]">{clauseNo(r)}</span>
                <span className="min-w-0 flex-1 font-[680] leading-snug">{r.title}{papers[0] && <span className="block truncate text-[0.95rem] font-normal text-soft md:hidden">{bare(papers[0])}</span>}</span>
                {f.status === 'pending' ? <span className="shrink-0 text-[0.95rem] text-desk-soft">Not checked yet</span> : <span className="stroke shrink-0"><StatusTag status={f.status} /></span>}
              </div>
              <div className="flex flex-col justify-center gap-6 max-md:hidden md:col-start-3">
                {papers.map((d) => <Paper key={d.id} a={a} row={row} d={d} live onOpen={setPage} />)}
                {f.status !== 'pending' && !papers.length && <p data-tie={`row-${r.id}:none`} className={`appear ${LOOK[f.status].lit}`}>No paper proves it</p>}
              </div>
            </li>
          )
        })}
      </ul>
      {page && <FullPage a={a} {...page} onClose={() => setPage(null)} />}
    </div>
  )
}
const LIVE = 'grid items-center md:grid-cols-[minmax(0,1.5fr)_minmax(3rem,0.32fr)_minmax(0,1.1fr)]'

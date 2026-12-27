import { ArrowLeft, ArrowRight, Copy, Search } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { BASIS_LABEL, byUrgency, clauseNo, evidenceOf, formatDay, plural, STATUS_LABEL } from '../lib'
import type { Ambiguity, Analysis, Citation, Finding, Requirement } from '../types'
import { PageLink, PageProof, preload } from './PageProof'
import { Claim, landing, Reach, Result, strikeOut } from './RuleCheck'
import { LINE, reach, StatusIcon, Stroke } from './Status'
import { bend, type Spot, type Tie, Ties } from './Ties'

const tenderQuotes = (r: Requirement): Citation[] => [r.citation, ...(r.exemption ? [r.exemption] : [])].filter((c) => c.verified)

/** One clause at a time on the desk: the tender's words, the business's words, and the stroke that shows how far the proof reaches. */
export function Proof({ a, selected, onSelect, onPlan }: { a: Analysis; selected?: string; onSelect: (id: string) => void; onPlan: () => void }) {
  const urgent = useMemo(() => byUrgency(a), [a])
  const rows = useMemo(() => [...urgent].sort((x, y) => a.requirements.indexOf(x.requirement) - a.requirements.indexOf(y.requirement)), [a, urgent])
  const wanted = rows.find((r) => r.requirement.id === selected || r.requirement.clause === selected) ?? urgent[0] // problems open first
  const index = rows.indexOf(wanted)
  const current = rows[index]
  const strip = useRef<HTMLUListElement>(null)
  const [before, after] = [rows[index - 1]?.requirement, rows[index + 1]?.requirement]
  useEffect(() => {
    const next = rows[index + 1]
    if (next) preload(a, [...tenderQuotes(next.requirement), ...evidenceOf(a, next.finding).map((e) => e.citation)])
    const chip = strip.current?.children[index] as HTMLElement | undefined // the strip scrolls sideways when there are many clauses
    if (chip && strip.current) strip.current.scrollLeft = chip.offsetLeft - strip.current.clientWidth / 2 + chip.offsetWidth / 2
  }, [a, rows, index])
  if (!current) return <div className="on-desk min-h-[60vh]"><p className="wrap py-16 text-xl">No requirement was found in this tender. Check that the right file was uploaded.</p></div>
  const { requirement: r, finding: f } = current

  function onKey(e: React.KeyboardEvent) {
    const next = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? after : e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? before : undefined
    if (!next) return
    e.preventDefault()
    onSelect(next.id)
    document.getElementById(`clause-${next.id}`)?.focus({ preventScroll: true })
  }

  const step = (to: Requirement | undefined, label: string, icon: React.ReactNode) => (
    <button type="button" disabled={!to} onClick={() => to && onSelect(to.id)} aria-label={to ? `${label}: ${to.title}` : label} className="btn btn-ghost size-11 p-0">{icon}</button>
  )
  return (
    <div className="on-desk pb-14 pt-3 short:pt-1.5">
      <div className="wrap">
        <ul ref={strip} onKeyDown={onKey} className="-mx-2.5 flex gap-1 overflow-x-auto py-1 [scrollbar-width:none]" aria-label="Clauses">
          {rows.map(({ requirement: q, finding: g }) => {
            const active = q.id === r.id
            return (
              <li key={q.id} className="min-w-[5.9rem] flex-1">
                <button type="button" id={`clause-${q.id}`} onClick={() => onSelect(q.id)} aria-pressed={active} tabIndex={active ? 0 : -1} title={q.title} aria-label={`Clause ${clauseNo(q)}, ${q.title}: ${STATUS_LABEL[g.status]}`}
                  className={`flex min-h-12 w-full flex-col justify-center rounded-control border px-2.5 py-1.5 leading-none transition-colors ${active ? 'border-white bg-white text-ink' : 'border-transparent text-white hover:border-desk-line hover:bg-white/10'}`}>
                  <span className="flex items-center justify-between gap-1.5 font-[700]"><span className="truncate">{clauseNo(q)}</span><StatusIcon status={g.status} size={16} plain={!active} /></span>
                  <span className="mt-1.5 block h-2.5 w-full"><Stroke status={g.status} share={reach(g.measure)} /></span>
                </button>
              </li>
            )
          })}
        </ul>
        <div className="mb-4 mt-3.5 grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-6 short:mb-3 short:mt-1.5">
          <h1 className="heading text-[1.9rem] sm:text-[2.3rem] short:text-[2rem]">{r.title}</h1>
          <p className="mt-1 max-w-[80ch] text-[1.2rem] leading-snug max-sm:col-span-2 sm:col-start-1">{f.explanation || 'This clause was not assessed.'}</p>
          <div className="col-start-2 row-start-1 flex gap-2 pt-0.5 sm:row-end-3">{step(before, 'Previous clause', <ArrowLeft size={19} aria-hidden />)}{step(after, 'Next clause', <ArrowRight size={19} aria-hidden />)}</div>
        </div>
        <Clause key={r.id} a={a} r={r} f={f} onPlan={onPlan} />
      </div>
    </div>
  )
}

/** Turns the title of a step into the middle of a sentence. The name of the document keeps its capitals. */
const inSentence = (title: string) => (title.startsWith('Optional: ') ? 'add proof if you have it' : title.replace(/^[A-Z](?=[a-z])/, (c) => c.toLowerCase()).replace(': ', ' the '))

function Clause({ a, r, f, onPlan }: { a: Analysis; r: Requirement; f: Finding; onPlan: () => void }) {
  const evidence = evidenceOf(a, f)
  const asks = tenderQuotes(r)
  const unclear = a.ambiguities.find((x) => x.requirement_id === r.id)
  const step = a.actions.find((x) => x.requirement_id === r.id)
  const closing = a.key_dates.find((k) => k.kind === 'bid_submission' && k.citation.verified)
  const shows = a.synthetic ? 'The business shows' : 'You show'
  const beside = evidence.length > 0 && !f.overruled // under the tender's words there is room. A claim that is struck out stays above the gap that strikes it

  // Each line starts at quoted words, leaves its paper towards the middle, runs down, and lands where the proof ends.
  const down = (at: (name: string) => Spot | null, x: number, y: number) => {
    const gutter = at('gutter')
    const end = gutter && landing(at, gutter.x)
    if (!gutter || !end) return null
    const land = end.x >= gutter.x && end.x - gutter.x < 40 ? gutter.x : end.x // just short of the end it can run straight down, still on the proven part
    return bend([[x, y], [gutter.x, y], [gutter.x, end.top - 14], [land, end.top - 14], [land, end.top + 1]])
  }
  const yellow = { color: LINE.supported, width: 6 }
  const ties: Tie[] = [
    ...asks.map((_, i): Tie => ({ ...yellow, id: `ask-${i}`, delay: 120, path: (at) => { const from = at(`ask-${i}`); return from && down(at, from.right - 1, from.y) } })),
    ...evidence.slice(0, 12).map((_, i): Tie => ({ ...yellow, id: `show-${i}`, delay: 200 + Math.min(i, 5) * 60, path: (at) => { const from = at(`show-${i}`); return from && down(at, from.left + 1, from.y) } })),
    { id: 'none', color: LINE.missing_evidence, width: 4, dashed: true, delay: 200, path: (at) => {
      const [gutter, from] = [at('gutter'), at('none')]
      return gutter && from ? bend([[from.left, from.y], [gutter.x + 5, from.y]]) : null
    } },
    ...(f.overruled ? [strikeOut(f.status)] : []),
  ]

  return (
    <article className="relative isolate">
      <Ties ties={ties} />
      <div className="grid items-start lg:grid-cols-[minmax(0,1fr)_3rem_minmax(0,1fr)] lg:grid-rows-[auto_1fr] xl:grid-cols-[minmax(0,1fr)_4rem_minmax(0,1fr)]">
        <div className={beside ? '' : 'lg:row-span-2'}><PageProof a={a} citations={asks} title={`Clause ${clauseNo(r)} asks for${r.mandatory ? '' : ', as desirable'}`} tie="ask" air={0.014} /></div>
        <div className="ml-9 h-6 w-[6px] bg-mark lg:hidden" aria-hidden />
        <div data-tie="gutter" className="hidden self-stretch lg:row-span-2 lg:block" aria-hidden />
        <div className={beside ? 'lg:row-span-2' : ''}>
          {evidence.length > 0 ? <PageProof a={a} citations={evidence.map((e) => e.citation)} title={shows} tie="show" air={0.028} /> : <Nothing a={a} f={f} title={shows} />}
        </div>
        <div className={`relative min-h-6 lg:row-start-2 lg:min-h-0 ${beside ? 'lg:col-start-1' : 'lg:col-start-3'}`}>
          <div className={`absolute inset-y-0 left-9 w-[6px] lg:hidden ${evidence.length ? 'bg-mark' : 'bg-gap-lit'}`} aria-hidden />
          {f.ai_rationale && <div className={`pl-20 pt-4 max-lg:pb-9 short:pt-2.5 ${f.overruled ? 'lg:pl-9' : 'lg:pl-1'}`}><Claim says={`“${f.ai_rationale}”`} overruled={f.overruled} status={f.status} className="mt-0.5 text-[1.25rem] short:text-[1.15rem]" /></div>}
        </div>
      </div>
      {r.amends && <p className="mt-3 text-desk-soft">The corrigendum replaced the original wording of this clause.</p>}
      <div className="grid gap-y-4 lg:mt-9 lg:grid-cols-[minmax(0,1fr)_19rem] short:mt-6">
        <div>
          <Reach status={f.status} m={f.measure} note={
            <>
              {f.measure?.unit === 'days' ? <span className="block">Counted from {formatDay(a.as_of)}, the day of the check.{closing && <> The closing date is on <PageLink a={a} c={closing.citation} />.</>}</span> : f.computation && <span className="block [overflow-wrap:anywhere]">{f.computation}</span>}
              {BASIS_LABEL[f.basis]}.{evidence.some((e) => e.found_by === 'rule') && ' Some figures were read by a rule because the model skipped them.'}
            </>
          } />
          {unclear && <Unclear x={unclear} r={r} />}
        </div>
        <Result status={f.status} className="self-start">
          {step ? (
            <>
              <p className="leading-snug"><strong>Next:</strong> {inSentence(step.title)}{step.due && <>, by {formatDay(step.due)}</>}.</p>
              <button type="button" onClick={onPlan} className="btn btn-light mt-3">See the steps<ArrowRight size={17} aria-hidden /></button>
            </>
          ) : <p className="leading-snug">{f.status === 'supported' ? 'Nothing is left to do for this clause.' : 'Read both passages and decide.'}</p>}
        </Result>
      </div>
    </article>
  )
}

/** An empty place on the desk. The line that should start here has nothing to hold on to. */
function Nothing({ a, f, title }: { a: Analysis; f: Finding; title: string }) {
  const papers = a.documents.filter((d) => d.role === 'vendor')
  return (
    <section data-tie="none" className="flex min-h-48 flex-col justify-center rounded-sheet border-2 border-dashed border-gap-lit p-5 lg:min-h-40" aria-label={title}>
      <h2 className="text-[1.05rem] font-[700]">{title}</h2>
      <p className="heading mt-1 text-[1.6rem]">Nothing in the upload proves this clause.</p>
      {f.searched_for.length > 0 && (
        <p className="mt-2 flex gap-2 text-desk-soft"><Search size={18} className="mt-0.5 shrink-0" aria-hidden />
          <span>Searched all {plural(papers.length, 'paper')}, {plural(papers.reduce((n, d) => n + d.pages.length, 0), 'page')}, for {f.searched_for.map((q) => `“${q}”`).join(', ')}.</span></p>
      )}
    </section>
  )
}

function Unclear({ x, r }: { x: Ambiguity; r: Requirement }) {
  if (x.resolved) return <p className="mt-3">The unclear words are defined elsewhere in the tender: <span className="doc">“{x.definition?.quote}”</span></p>
  return (
    <div className="mt-4">
      <p className="font-[660]">The tender never defines these words:</p>
      <ul className="mt-1.5 flex flex-wrap gap-1.5">{x.phrases.map((p) => <li key={p} className="doc rounded-[4px] border border-dashed border-ask-lit px-2 py-0.5 text-[1.12rem] text-ask-lit">{p}</li>)}</ul>
      <p className="mt-3"><strong>Ask the authority:</strong> {x.question}</p>
      <CopyButton text={`Clause ${clauseNo(r)}: ${x.question}`} label="Copy the question" />
    </div>
  )
}

export function CopyButton({ text, label }: { text: string; label: string }) {
  const [state, setState] = useState<'idle' | 'done' | 'failed'>('idle')
  async function copy() {
    try { await navigator.clipboard.writeText(text); setState('done') } catch { setState('failed') }
    setTimeout(() => setState('idle'), 2500)
  }
  return (
    <button type="button" onClick={copy} className="btn btn-quiet mt-2 px-3.5" aria-live="polite">
      <Copy size={16} aria-hidden />{state === 'done' ? 'Copied' : state === 'failed' ? 'Select the text to copy it' : label}
    </button>
  )
}

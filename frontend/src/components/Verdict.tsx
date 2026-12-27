import { ArrowRight, CircleAlert, CircleCheck, CircleX } from 'lucide-react'
import type { RefObject } from 'react'
import { byUrgency, clauseNo, daysBetween, formatDay, plural, STATUS_LABEL, VERDICT_LABEL } from '../lib'
import type { Analysis, Status } from '../types'
import { EvidenceMap } from './EvidenceMap'
import { ExportButton } from './ExportButton'
import { reach, Stroke, VERDICT_LOOK } from './Status'

const DATE_LABEL: Record<string, string> = {
  published: 'Tender published', query_deadline: 'Last day for questions', bid_submission: 'Bids close', bid_opening: 'Bids opened',
}
const IN_WORDS: [Status, string][] = [['supported', 'proven'], ['not_met', 'not met'], ['missing_evidence', 'without evidence'], ['needs_review', 'for a person to judge'], ['pending', 'not assessed']]

/** The decision in one look, then every clause tied to its proof. */
export function Verdict({ a, fresh, heading, onOpen, onPlan }: { a: Analysis; fresh: boolean; heading: RefObject<HTMLHeadingElement | null>; onOpen: (id: string) => void; onPlan: () => void }) {
  const r = a.readiness!
  const due = a.key_dates.find((k) => k.kind === 'bid_submission')
  const left = due && daysBetween(a.as_of, due.day)
  const rows = byUrgency(a)
  // Reasons that only list clauses by name are left out, because the map shows those clauses. All others, such as a passed closing date, stay.
  const other = r.verdict === 'BID' ? [] : r.reasons.filter((x) => !rows.some((o) => x.includes(o.requirement.title)))
  return (
    <>
      <section className="wrap grid gap-x-16 gap-y-8 pb-10 pt-6 lg:grid-cols-[minmax(0,1fr)_27rem] lg:grid-rows-[auto_1fr] lg:pt-7 short:pb-7 short:pt-4" aria-labelledby="verdict">
        <div>
          <h1 id="verdict" ref={heading} tabIndex={-1} className={`display stamped -ml-1 outline-none ${VERDICT_LOOK[r.verdict].text} ${fresh ? 'stroke' : ''} ${r.verdict === 'NEEDS_HUMAN_REVIEW' ? 'leading-[0.86] text-[clamp(4.4rem,10vw,9rem)]' : 'text-[clamp(6.4rem,15vw,13.5rem)]'}`}>{VERDICT_LABEL[r.verdict]}</h1>
          <p className="mt-4 max-w-[60ch] text-[1.45rem] leading-snug">{r.headline}.{due && left !== undefined && left >= 0 && <> Bids close <strong className="whitespace-nowrap font-[680]">{formatDay(due.day)}</strong>, <span className="whitespace-nowrap">{plural(left, 'day')} left.</span></>}</p>
          {other.map((x) => <p key={x} className="mt-3 flex gap-2.5 text-lg"><CircleAlert size={22} className="mt-0.5 shrink-0 text-bad" aria-hidden />{x}</p>)}
          {r.mandatory_total > 0 && <Tally a={a} onOpen={onOpen} />}
        </div>
        <Next a={a} onOpen={onOpen} onPlan={onPlan} />
        <div className="flex w-full max-w-[23rem] items-end gap-2">
          <ExportButton id={a.id} kind="pdf" label="Dossier (PDF)" />
          <ExportButton id={a.id} kind="csv" label="Matrix (CSV)" />
        </div>
      </section>
      <section className="on-desk py-10 lg:py-14" aria-labelledby="matrix">
        <div className="wrap">
          {rows.length ? <EvidenceMap a={a} onOpen={onOpen} title={<h2 id="matrix" className="display text-[clamp(2.3rem,4.2vw,3.7rem)]">Every clause, tied to its proof</h2>} />
            : <p id="matrix" className="text-xl">No requirement was found in this tender. Check that the right file was uploaded.</p>}
        </div>
      </section>
      <Facts a={a} />
    </>
  )
}

/** One stroke for each mandatory clause, in tender order and to scale. Each one opens its proof. */
function Tally({ a, onOpen }: { a: Analysis; onOpen: (id: string) => void }) {
  const list = a.requirements.filter((x) => x.mandatory).map((x) => ({ x, f: a.findings.find((f) => f.requirement_id === x.id) }))
  const counts = IN_WORDS.map(([s, words]) => [list.filter((x) => (x.f?.status ?? 'pending') === s).length, words] as const).filter(([n]) => n)
  const few = list.length <= 12 // with more clauses the strokes stay, and the numbers go
  return (
    <div className="mt-7 max-w-[46rem]">
      <p className="text-lg"><strong className="font-[700]">{a.readiness!.mandatory_supported} of {a.readiness!.mandatory_total} mandatory clauses proven.</strong>{' '}
        <span className="text-soft">{counts.filter(([, w]) => w !== 'proven').map(([n, w]) => `${n} ${w}`).join(', ')}</span></p>
      <ul className={`mt-2 grid ${few ? 'grid-cols-4 gap-x-1.5 sm:auto-cols-fr sm:grid-flow-col sm:grid-cols-none' : 'grid-cols-[repeat(auto-fill,minmax(2.75rem,1fr))] gap-x-1'}`} aria-label="Mandatory clauses">
        {list.map(({ x, f }) => (
          <li key={x.id}>
            <button type="button" onClick={() => onOpen(x.id)} title={`${x.title}: ${STATUS_LABEL[f?.status ?? 'pending']}`} aria-label={`Clause ${clauseNo(x)}, ${x.title}: ${STATUS_LABEL[f?.status ?? 'pending']}`}
              className="group flex min-h-11 w-full flex-col justify-center py-1.5 text-left">
              <span className="block h-6 w-full transition-transform group-hover:-translate-y-0.5"><Stroke status={f?.status ?? 'pending'} share={reach(f?.measure)} /></span>
              {few && <span className="mt-1 text-[0.95rem] leading-none text-soft group-hover:text-press group-hover:underline">{clauseNo(x)}</span>}
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}

const OBSTACLE = { DONT_BID: 'The biggest obstacle', NEEDS_HUMAN_REVIEW: 'What a person must judge', BID: '' } as const

/** What matters most and the one thing to do about it. */
function Next({ a, onOpen, onPlan }: { a: Analysis; onOpen: (id: string) => void; onPlan: () => void }) {
  const top = byUrgency(a).find((x) => x.requirement.mandatory && x.finding.status !== 'supported')
  const step = a.actions.find((x) => x.kind !== 'prepare') ?? a.actions.find((x) => !x.requirement_id) ?? a.actions[0]
  return (
      <aside className="sheet self-start p-5 shadow-slip sm:p-6 lg:col-start-2 lg:row-span-2 lg:row-start-1" aria-labelledby="first-step">
        {top && a.readiness!.verdict !== 'BID' && (
          <div className="mb-5 border-b border-line pb-5">
            <h2 className="font-[700]">{OBSTACLE[a.readiness!.verdict]}</h2>
            <p className="mt-1.5 text-[1.3rem] leading-snug">{top.finding.explanation || `${top.requirement.title} was not assessed.`}</p>
            <button type="button" onClick={() => onOpen(top.requirement.id)} className="btn btn-quiet mt-3.5">See the proof<ArrowRight size={18} aria-hidden /></button>
          </div>
        )}
        <h2 id="first-step" className="font-[700]">{step ? 'Do this first' : a.readiness!.verdict === 'BID' ? 'Nothing is left to do' : 'Settle the points in the list first'}</h2>
        {step && (
          <>
            <p className="mt-1.5 text-[1.3rem] leading-snug">{step.title}</p>
            {step.due && <p className="mt-1 text-soft">By <strong className="text-ink">{formatDay(step.due)}</strong>, {plural(Math.max(0, daysBetween(a.as_of, step.due)), 'day')} left</p>}
            <button type="button" onClick={onPlan} className="btn btn-primary mt-3.5">{a.actions.length > 2 ? `See all ${a.actions.length} steps` : a.actions.length === 2 ? 'See both steps' : 'Open the action plan'}<ArrowRight size={18} aria-hidden /></button>
          </>
        )}
      </aside>
  )
}

function Facts({ a }: { a: Analysis }) {
  const dates = a.key_dates.filter((k) => DATE_LABEL[k.kind])
  return (
    <div className="wrap grid gap-x-16 gap-y-12 py-12 lg:grid-cols-2">
      <section aria-labelledby="tender">
        <h2 id="tender" className="heading text-[1.8rem]">The tender</h2>
        <p className="doc mt-3 text-[1.25rem] leading-snug">{a.tender_title || a.label}</p>
        <p className="mt-1 text-soft [overflow-wrap:anywhere]">{[a.authority, a.tender_number].filter(Boolean).join(', ')}</p>
        <dl className="mt-5 border-t border-line">
          {a.estimated_value && <Fact name="Estimated value">{a.estimated_value.replace(/\s*\(.*$/s, '')}</Fact>}
          {dates.map((k) => {
            const left = daysBetween(a.as_of, k.day)
            const counts = k.kind === 'bid_submission' || k.kind === 'query_deadline'
            return <Fact key={k.kind + k.day} name={DATE_LABEL[k.kind]}>{formatDay(k.day)}{counts && <span className={`font-normal ${left < 0 ? 'text-bad' : 'text-soft'}`}>, {left < 0 ? 'passed' : left === 0 ? 'today' : `${plural(left, 'day')} left`}</span>}</Fact>
          })}
        </dl>
        {a.documents.filter((d) => d.role === 'tender').length === 1 && <p className="mt-4 text-soft">Only one tender file was checked. Look for corrigenda before you decide.</p>}
      </section>
      <section aria-labelledby="checks">
        <h2 id="checks" className="heading text-[1.8rem]">Cross-checks</h2>
        <p className="mt-3 text-soft">Run by fixed rules on {plural(a.documents.filter((d) => d.role === 'vendor').length, 'document')} from {a.vendor_name || 'your business'}.</p>
        <ul className="mt-5 border-t border-line">
          <Check ok={!a.coverage.unmapped.length ? 'pass' : 'warn'} title="No bidder duty was skipped"
            detail={a.coverage.unmapped.length ? `${plural(a.coverage.unmapped.length, 'sentence')} could not be linked to a clause above.` : `All ${a.coverage.total} sentences that put a duty on bidders are covered.`} />
          {a.integrity.map((c) => <Check key={c.id} ok={c.outcome} title={c.title} detail={c.detail} />)}
        </ul>
      </section>
    </div>
  )
}

function Fact({ name, children }: { name: string; children: React.ReactNode }) {
  return <div className="flex flex-wrap justify-between gap-x-6 border-b border-line py-2.5"><dt className="text-soft">{name}</dt><dd className="font-[660]">{children}</dd></div>
}

function Check({ ok, title, detail }: { ok: 'pass' | 'warn' | 'fail'; title: string; detail: string }) {
  const Icon = ok === 'pass' ? CircleCheck : ok === 'warn' ? CircleAlert : CircleX
  return (
    <li className="flex gap-3 border-b border-line py-2.5">
      <Icon size={21} className={`mt-0.5 shrink-0 ${ok === 'pass' ? 'text-ok' : ok === 'warn' ? 'text-gap' : 'text-bad'}`} aria-hidden />
      <span><span className="font-[660]">{title}</span><span className="block text-soft [overflow-wrap:anywhere]">{detail}</span></span>
    </li>
  )
}

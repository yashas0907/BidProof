import { Gavel } from 'lucide-react'
import { useMemo, useState } from 'react'
import { formatDay, plural } from '../lib'
import type { Analysis, TraceEvent } from '../types'
import { StatusIcon } from './Status'

const LABEL = { ok: '', info: '', rejected: 'Refused by a check', blocked: 'Stopped by a rule', error: 'Error' } as const
/** The detail of these steps is what Gemini wrote. All other tools report a plain result. */
const GEMINI_WROTE = new Set(['record_plan', 'identify_ambiguity'])

/** Quotation marks, unless the words bring their own. */
export const quoted = (text: string) => (/^[“"]/.test(text) ? text : `“${text}”`)

/** Splits a step into its two voices: what Gemini said, and what the tool or rule answered. */
export function voices(e: TraceEvent) {
  const own = GEMINI_WROTE.has(e.tool ?? '')
  return { gemini: e.reason || (own ? e.detail : ''), answer: own && !e.reason ? '' : e.detail }
}

const tone = (e: TraceEvent) => (e.overruled || e.outcome === 'error' ? 'bg-bad-tint' : e.outcome === 'blocked' || e.outcome === 'rejected' ? 'bg-gap-tint' : '')

/** The whole run as a two-column record. Left is always Gemini, right is always the tools and rules. */
export function AgentLog({ a }: { a: Analysis }) {
  const [only, setOnly] = useState(false)
  const stopped = useMemo(() => a.trace.filter((e) => e.outcome === 'rejected' || e.outcome === 'blocked' || e.overruled), [a.trace])
  const refused = stopped.filter((e) => !e.overruled).length
  const overruled = a.findings.filter((f) => f.overruled).length
  return (
    <div className="wrap pb-16 pt-9">
      <h1 className="display text-[clamp(2.3rem,4.2vw,3.7rem)]">What the agent did</h1>
      <p className="mt-2 max-w-[70ch] text-lg text-soft">Gemini chooses each step and says why. The tools do the work, and fixed rules can refuse a step or overrule a reading.</p>
      <dl className="mt-6 grid gap-x-8 gap-y-4 border-y border-line py-5 xs:grid-cols-2 lg:grid-cols-5">
        <Fact name="Tool calls" value={String(a.trace.filter((e) => e.actor === 'tool').length)} />
        <Fact name="Refused or stopped" value={refused ? `${refused}, then corrected` : 'None'} />
        <Fact name="Gemini overruled" value={overruled ? `On ${plural(overruled, 'clause')}` : 'Never'} />
        <Fact name="Invented quotations" value={a.rejected_citations.length ? `${a.rejected_citations.length} caught and dropped` : 'None found'} />
        <Fact name={a.mode === 'recorded' ? 'Recorded model answers' : 'Model requests'} value={`${a.model_calls}, by ${a.models_used.join(', ') || 'no model'}${a.recorded_on ? `, on ${formatDay(a.recorded_on)}` : ''}`} />
      </dl>
      {a.plan.length > 0 && (
        <details className="border-b border-line">
          <summary className="flex min-h-12 cursor-pointer items-center font-[660] text-press hover:underline">The plan Gemini wrote before it started</summary>
          <ol className="list-decimal space-y-1 pb-5 pl-6">{a.plan.map((s, i) => <li key={i}>{s.goal}</li>)}</ol>
        </details>
      )}
      {stopped.length > 0 && (
        <label className="mt-4 flex min-h-11 w-fit cursor-pointer items-center gap-2">
          <input type="checkbox" checked={only} onChange={(e) => setOnly(e.target.checked)} className="size-5 accent-press" />Only where a rule stepped in
        </label>
      )}
      <div aria-hidden className="mt-3 hidden bg-ink text-white grid-cols-[3rem_minmax(0,1fr)_minmax(0,1.25fr)] gap-x-5 rounded-t-sheet px-4 py-2.5 font-[700] md:grid"><span /><span>Gemini says</span><span>The tools and rules answer</span></div>
      <ol className="sheet divide-y divide-line shadow-slip md:rounded-t-none">
        {(only ? stopped : a.trace).map((e) => {
          const { gemini, answer } = voices(e)
          return (
            <li key={e.seq} className={`grid gap-x-5 gap-y-2 px-4 py-3.5 md:grid-cols-[3rem_minmax(0,1fr)_minmax(0,1.25fr)] ${tone(e)}`}>
              <span className="heading text-[1.15rem] text-soft max-md:hidden">{e.seq}</span>
              <div>
                {gemini ? <p>{e.overruled ? <del className="struck [--strike:var(--color-bad)]">{quoted(gemini)}</del> : quoted(gemini)}</p> : <p className="text-soft max-md:hidden">No model was involved.</p>}
                {e.tool && <p className="mt-1 text-[0.95rem] text-soft">Called <code className="font-sans font-[600]">{e.tool.replaceAll('_', ' ')}</code>{e.duration_ms !== null && e.duration_ms >= 100 && `, ${(e.duration_ms / 1000).toFixed(1)} s`}</p>}
              </div>
              <div className="max-md:border-t max-md:border-line max-md:pt-2">
                <p className="flex items-start gap-2 font-[680]">{e.status && <span className="mt-0.5"><StatusIcon status={e.status} /></span>}{e.title}</p>
                {e.overruled && <p className="mt-0.5 flex items-center gap-1.5 font-[700] text-bad"><Gavel size={17} aria-hidden />The rule overruled Gemini</p>}
                {LABEL[e.outcome] && <p className={`font-[680] ${e.outcome === 'error' ? 'text-bad' : 'text-gap'}`}>{LABEL[e.outcome]}</p>}
                {answer && <p className="mt-0.5 [overflow-wrap:anywhere]">{answer}</p>}
              </div>
            </li>
          )
        })}
      </ol>
    </div>
  )
}

function Fact({ name, value }: { name: string; value: string }) {
  return <div><dt className="text-[0.95rem] text-soft">{name}</dt><dd className="font-[680] leading-snug [overflow-wrap:anywhere]">{value}</dd></div>
}

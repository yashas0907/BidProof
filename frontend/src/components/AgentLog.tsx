import { Ban, Check, CircleAlert, Gavel, Info, OctagonMinus } from 'lucide-react'
import { useMemo, useState } from 'react'
import { plural } from '../lib'
import type { Analysis, TraceEvent } from '../types'
import { StatusIcon } from './Status'

const LOOK = {
  ok: { icon: Check, tone: 'text-ok', label: '' },
  info: { icon: Info, tone: 'text-soft', label: '' },
  rejected: { icon: Ban, tone: 'text-bad', label: 'Refused by a check' },
  blocked: { icon: OctagonMinus, tone: 'text-gap', label: 'Stopped by a rule' },
  error: { icon: CircleAlert, tone: 'text-bad', label: 'Error' },
} as const

/** Whose words the detail of a step holds. All other tools report a plain result. */
const VOICE: Record<string, string> = { match_evidence_to_requirement: 'Check', record_plan: 'Agent', identify_ambiguity: 'Agent' }

/** Keeps the two voices apart: what the agent said, and what the check or tool found. */
export function LogEntry({ event }: { event: TraceEvent }) {
  const { icon: Icon, tone, label } = LOOK[event.outcome]
  const voice = VOICE[event.tool ?? ''] ?? 'Result'
  return (
    <li className={`grid grid-cols-[1.5rem_1fr] gap-x-3 px-5 py-3 ${event.overruled ? 'bg-bad-tint' : event.outcome === 'blocked' || event.outcome === 'rejected' ? 'bg-gap-tint' : ''}`}>
      <span className="mt-0.5">{event.status ? <StatusIcon status={event.status} /> : <Icon size={19} strokeWidth={2.4} className={tone} aria-hidden />}</span>
      <div className="min-w-0">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4">
          <span className="font-semibold">{event.title}</span>
          {event.tool && <span className="font-mono text-[0.8rem] text-soft">{event.tool}{event.duration_ms !== null && event.duration_ms >= 100 ? `, ${(event.duration_ms / 1000).toFixed(1)} s` : ''}</span>}
        </div>
        {event.overruled && <p className="flex items-center gap-1.5 font-semibold text-bad"><Gavel size={17} aria-hidden />The rules overruled the agent</p>}
        {label && <p className={`font-semibold ${tone}`}>{label}</p>}
        <dl className="grid max-w-[84ch] grid-cols-[3.4rem_1fr] text-soft">
          {event.reason && <><dt className="font-semibold text-stamp">Agent</dt><dd>{event.overruled ? <del>“{event.reason}”</del> : <>“{event.reason}”</>}</dd></>}
          {event.detail && <><dt className={`font-semibold ${voice === 'Agent' ? 'text-stamp' : 'text-ink'}`}>{voice}</dt><dd className="[overflow-wrap:anywhere]">{event.detail}</dd></>}
        </dl>
      </div>
    </li>
  )
}

export function AgentLog({ a }: { a: Analysis }) {
  const [only, setOnly] = useState(false)
  const stopped = useMemo(() => a.trace.filter((e) => e.outcome === 'rejected' || e.outcome === 'blocked'), [a.trace])
  const calls = a.trace.filter((e) => e.actor === 'tool').length
  const overruled = a.findings.filter((f) => f.overruled).length
  return (
    <div className="grid items-start gap-6 lg:grid-cols-[1fr_20rem]">
      <section className="panel order-2 overflow-hidden pt-4 lg:order-1" aria-labelledby="log">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 pb-3">
          <h2 id="log" className="text-xl font-bold">What the agent did</h2>
          {stopped.length > 0 && (
            <label className="-my-2 flex min-h-11 cursor-pointer items-center gap-2">
              <input type="checkbox" checked={only} onChange={(e) => setOnly(e.target.checked)} className="size-4 accent-stamp" />Only refused steps
            </label>
          )}
        </div>
        <ol className="divide-y divide-line">{(only ? stopped : a.trace).map((e) => <LogEntry key={e.seq} event={e} />)}</ol>
      </section>
      <aside className="panel order-1 p-5 lg:sticky lg:top-4 lg:order-2">
        <h2 className="text-xl font-bold">Run details</h2>
        <dl className="mt-3 space-y-3">
          <Fact name="Tool calls" value={String(calls)} />
          <Fact name="Refused or stopped" value={stopped.length ? `${stopped.length}. The agent had to correct itself.` : 'None'} />
          <Fact name="Agent overruled by rules" value={overruled ? plural(overruled, 'clause') : 'Never'} />
          <Fact name="Invented quotations" value={a.rejected_citations.length ? `${a.rejected_citations.length} caught and dropped` : 'None found'} />
          <Fact name={a.mode === 'recorded' ? 'Recorded model answers' : 'Model requests'} value={`${a.model_calls}, by ${a.models_used.join(', ') || 'no model'}`} />
        </dl>
        {a.plan.length > 0 && (
          <>
            <h3 className="mt-5 font-semibold">The agent’s plan</h3>
            <ol className="mt-1 list-decimal space-y-1 pl-5 text-soft">{a.plan.map((s, i) => <li key={i}>{s.goal}</li>)}</ol>
          </>
        )}
      </aside>
    </div>
  )
}

function Fact({ name, value }: { name: string; value: string }) {
  return <div><dt className="text-[0.95rem] text-soft">{name}</dt><dd className="font-semibold [overflow-wrap:anywhere]">{value}</dd></div>
}

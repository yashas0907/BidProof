import { Check, LoaderCircle } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { byUrgency, PHASES } from '../lib'
import type { Analysis } from '../types'
import { LogEntry } from './AgentLog'
import { StatusTag } from './Status'

export function RunView({ a }: { a: Analysis }) {
  const furthest = Math.max(0, ...a.trace.map((e) => PHASES.findIndex((p) => p.id === e.phase)))
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => { list.current?.scrollTo({ top: list.current.scrollHeight, behavior: 'smooth' }) }, [a.trace.length])
  const rows = byUrgency(a).sort((x, y) => a.requirements.indexOf(x.requirement) - a.requirements.indexOf(y.requirement))

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
      <h1 className="text-3xl font-bold">{a.synthetic ? a.label : 'Checking your documents'}</h1>
      <p className="mt-1 text-soft">
        {a.mode === 'recorded' ? 'Replaying Gemini’s recorded answers. The checks run now.' : 'Running live. This usually takes one to three minutes. You can leave this page open.'}
      </p>
      <ol className="mt-6 grid grid-cols-5 gap-1.5" aria-label="Progress">
        {PHASES.map((p, i) => (
          <li key={p.id} aria-current={i === furthest ? 'step' : undefined}>
            <div className={`h-1.5 rounded-full transition-colors duration-300 ${i < furthest ? 'bg-stamp' : i === furthest ? 'pulse bg-stamp' : 'bg-[#c3ccd8]'}`} />
            <div className={`mt-2 flex items-center gap-1 text-[0.95rem] leading-tight ${i <= furthest ? 'font-semibold' : 'text-soft'}`}>
              {i < furthest && <Check size={15} strokeWidth={3} className="hidden text-stamp sm:block" aria-hidden />}{p.label}
            </div>
          </li>
        ))}
      </ol>
      <div className="mt-6 grid items-start gap-6 lg:grid-cols-[1.25fr_1fr]">
        <section className="panel" aria-labelledby="live-log">
          <h2 id="live-log" className="border-b border-line px-5 py-3 text-xl font-bold">Agent at work</h2>
          <div ref={list} className="h-[min(62dvh,36rem)] overflow-y-auto px-5" tabIndex={0} role="log" aria-label="Agent steps">
            <ol className="divide-y divide-line">{a.trace.map((e) => <LogEntry key={e.seq} event={e} />)}</ol>
            <Waiting a={a} />
          </div>
        </section>
        <section className="panel" aria-labelledby="live-clauses">
          <h2 id="live-clauses" className="border-b border-line px-5 py-3 text-xl font-bold">Tender clauses</h2>
          {rows.length === 0 ? <p className="px-5 py-6 text-soft">Clauses appear here once the agent has read the tender.</p> : (
            <ul className="divide-y divide-line">
              {rows.map(({ requirement: r, finding: f }) => (
                <li key={r.id} className="flex items-center justify-between gap-3 px-5 py-2.5">
                  <span className="min-w-0"><span className="block truncate font-semibold">{r.title}</span><span className="text-[0.95rem] text-soft">Clause {r.clause || r.id}{r.mandatory ? '' : ', desirable'}</span></span>
                  <span key={f.status} className={f.status === 'pending' ? '' : 'stroke'}><StatusTag status={f.status} /></span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  )
}

function Waiting({ a }: { a: Analysis }) {
  const [seconds, setSeconds] = useState(0)
  useEffect(() => {
    setSeconds(0)
    const t = setInterval(() => setSeconds((s) => s + 1), 1000)
    return () => clearInterval(t)
  }, [a.trace.length])
  return (
    <p className="flex items-center gap-3 border-t border-line py-4 text-soft">
      <LoaderCircle size={19} className="animate-spin text-stamp" aria-hidden />
      {a.status === 'queued' ? 'Waiting for a free slot' : 'The agent is working'}{seconds > 2 ? `, ${seconds} s` : ''}
      {seconds > 25 && '. Gemini is slow right now.'}
    </p>
  )
}

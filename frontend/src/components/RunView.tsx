import { Check, FileText, LoaderCircle } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { byUrgency, PHASES, plural } from '../lib'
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
      <h1 className="text-3xl font-bold">{a.vendor_name ? `Checking ${a.vendor_name}` : 'Reading the documents'}</h1>
      {a.tender_title && <p className="mt-1 text-lg">For the tender: {a.tender_title}</p>}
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
          <div ref={list} className="h-[min(46dvh,36rem)] lg:h-[min(62dvh,36rem)] overflow-y-auto focus-visible:-outline-offset-2" tabIndex={0} role="log" aria-label="Agent steps">
            <ol className="divide-y divide-line">{a.trace.map((e) => <LogEntry key={e.seq} event={e} />)}</ol>
            <Waiting a={a} />
          </div>
        </section>
        <section className="panel" aria-labelledby="live-clauses">
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 border-b border-line px-5 py-3">
            <h2 id="live-clauses" className="text-xl font-bold">{rows.length ? 'Tender clauses' : 'Files to check'}</h2>
            <span className="text-soft">{rows.length ? `${rows.filter((x) => x.finding.status !== 'pending').length} of ${rows.length} checked` : plural(a.documents.reduce((n, d) => n + d.pages.length, 0), 'page')}</span>
          </div>
          {rows.length === 0 ? <Files a={a} /> : (
            <ul className="divide-y divide-line">
              {rows.map(({ requirement: r, finding: f }) => (
                <li key={r.id} className="flex min-h-[3.4rem] items-center gap-3 px-5 py-1.5">
                  <span className="w-12 shrink-0 truncate text-soft">{r.clause || r.id}</span>
                  <span className="line-clamp-2 min-w-0 flex-1 font-semibold leading-tight">{r.title}</span>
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

/** Until the agent has listed the clauses, the real files are the only thing there is to show. */
function Files({ a }: { a: Analysis }) {
  return (
    <>
      <ul className="divide-y divide-line">
        {[...a.documents].sort((x, y) => Number(y.role === 'tender') - Number(x.role === 'tender')).map((d) => (
          <li key={d.id} className="flex min-h-11 items-center gap-3 px-5 py-1.5">
            <FileText size={19} className="shrink-0 text-stamp" aria-hidden />
            <span className="min-w-0 flex-1 truncate font-semibold">{d.filename}</span>
            <span className="shrink-0 text-soft">{d.role === 'tender' ? 'Tender, ' : ''}{plural(d.pages.length, 'page')}</span>
          </li>
        ))}
      </ul>
      <p className="border-t border-line px-5 py-3 text-soft">The tender’s clauses appear here once the agent has read them.</p>
    </>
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
    <p className="flex items-center gap-3 border-t border-line px-5 py-4 text-soft">
      <LoaderCircle size={19} className="animate-spin text-stamp" aria-hidden />
      {a.status === 'queued' ? 'Waiting for a free slot' : a.mode === 'live' ? 'Waiting for Gemini’s answer' : 'The agent is working'}{seconds > 2 ? `, ${seconds} s` : ''}
      {seconds > 25 && '. Gemini is slow right now.'}
    </p>
  )
}

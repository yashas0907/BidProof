import { Check, Gavel, LoaderCircle } from 'lucide-react'
import { useEffect, useState } from 'react'
import { plural } from '../lib'
import type { Analysis, TraceEvent } from '../types'
import { quoted, voices } from './AgentLog'
import { LiveMap, Thumb } from './EvidenceMap'
import { StatusIcon } from './Status'

/** The stages of a run. Each is ticked only when the run's own record shows that it happened. */
export function stagesOf(a: Analysis): { label: string; done: boolean }[] {
  const ran = (tool: string) => a.trace.some((e) => e.tool === tool && e.outcome === 'ok')
  return [
    { label: 'Open the files', done: a.trace.length > 0 },
    { label: 'List the clauses', done: ran('extract_tender_requirements') },
    { label: 'Read the papers', done: ran('extract_vendor_evidence') },
    { label: 'Match the proof', done: a.findings.length > 0 && a.findings.every((f) => f.status !== 'pending') },
    { label: 'Verify quotations', done: ran('verify_evidence_citation') },
    { label: 'Check the rules', done: ran('check_mandatory_conditions') },
    { label: 'Decide', done: a.readiness !== null },
  ]
}

export function RunView({ a }: { a: Analysis }) {
  const stages = stagesOf(a)
  const now = stages.findIndex((s) => !s.done)
  const tender = a.documents.filter((d) => d.role === 'tender')
  return (
    <div className="on-desk min-h-[calc(100dvh-4rem)] pb-14 pt-8 short:pt-4">
      <div className="wrap">
        <div className="flex flex-wrap items-end justify-between gap-x-10 gap-y-2">
          <div>
            <h1 className="display text-[clamp(2.3rem,4.2vw,3.7rem)]">{a.vendor_name ? `Checking ${a.vendor_name}` : 'Opening the documents'}</h1>
            {a.tender_title && <p className="mt-2 text-lg text-desk-soft">Against <span className="doc text-white">{a.tender_title}</span></p>}
          </div>
          <p className="max-w-[46ch] text-desk-soft">{a.mode === 'recorded' ? 'Recorded answers, replayed. Every check runs now.' : 'A live run, usually one to three minutes. You can leave this page open.'}</p>
        </div>
        <ol className="mt-6 grid grid-cols-7 gap-1.5 sm:gap-2" aria-label="Progress">
          {stages.map((s, i) => (
            <li key={s.label} aria-current={i === now ? 'step' : undefined}>
              <div className={`h-2 ${s.done ? 'stroke chisel bg-mark' : i === now ? 'pulse bg-white' : 'bg-desk-line/60'}`} />
              <p className={`mt-2 hidden items-center gap-1 leading-tight md:flex ${s.done || i === now ? 'font-[660]' : 'text-desk-soft'}`}>{s.done && <Check size={16} strokeWidth={3} className="shrink-0 text-mark" aria-hidden />}{s.label}<span className="sr-only">{s.done ? ', done' : ''}</span></p>
            </li>
          ))}
        </ol>
        <p className="mt-2 font-[660] md:hidden" aria-hidden>{now < 0 ? 'Finishing' : `Step ${now + 1} of ${stages.length}: ${stages[now].label}`}</p>
        <div className="mt-7 grid items-start gap-x-10 gap-y-7 short:mt-5 xl:grid-cols-[minmax(0,1fr)_24rem]">
          <Notes a={a} />
          <div className="xl:order-1">
            {a.requirements.length > 0 ? <LiveMap a={a} /> : (
              <div className="grid gap-x-12 gap-y-8 md:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
                <Pile a={a} title="The tender" docs={tender} all />
                <Pile a={a} title={a.synthetic ? 'The business papers' : 'Your papers'} docs={a.documents.filter((d) => d.role === 'vendor')} />
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

/** Until the agent has listed the clauses, the real pages are the only thing there is to show. */
function Pile({ a, title, docs, all = false }: { a: Analysis; title: string; docs: Analysis['documents']; all?: boolean }) {
  const pages = docs.flatMap((d) => (all ? d.pages.map((p) => ({ d, page: p.number })) : [{ d, page: 1 }]))
  return (
    <section aria-label={title}>
      <h2 className="heading text-[1.3rem]">{title}</h2>
      <p className="text-desk-soft">{plural(docs.length, 'file')}, {plural(docs.reduce((n, d) => n + d.pages.length, 0), 'page')}</p>
      <ul className="mt-4 flex flex-wrap gap-3">
        {pages.slice(0, 12).map(({ d, page }, i) => <li key={d.id + page} className="lay" style={{ animationDelay: `${i * 45}ms` }}><Thumb a={a} doc={d.id} page={page} className={all ? 'w-24' : 'w-16'} /></li>)}
      </ul>
      {pages.length > 12 && <p className="mt-2 text-desk-soft">and {plural(pages.length - 12, 'more', 'more')}</p>}
    </section>
  )
}

/** What is happening now, what finished last, and the steps before it, newest first. */
function Notes({ a }: { a: Analysis }) {
  const [seconds, setSeconds] = useState(0)
  useEffect(() => {
    setSeconds(0)
    const t = setInterval(() => setSeconds((s) => s + 1), 1000)
    return () => clearInterval(t)
  }, [a.trace.length, a.activity])
  const [last, ...earlier] = [...a.trace].reverse()
  const overruled = [last, ...earlier].find((e) => e?.overruled) // stays in view, because the next steps follow within a second
  const doing = a.status === 'queued' ? 'Waiting for a free slot' : a.activity || 'Starting'
  return (
    <section className="sheet overflow-hidden shadow-sheet xl:order-2" aria-label="Agent notes">
      <div className="flex gap-3 border-b border-line p-4">
        <LoaderCircle size={22} className="mt-0.5 shrink-0 animate-spin text-press" aria-hidden />
        <div>
          <h2 className="font-[700] leading-snug">{doing}</h2>
          <p className="text-soft">{a.mode === 'live' && a.status !== 'queued' ? 'Waiting for Gemini’s answer' : 'Working'}{seconds > 2 ? `, ${seconds} s` : ''}{seconds > 25 && '. Gemini is slow right now.'}</p>
        </div>
      </div>
      {last && <div aria-live="polite">{!last.overruled && <Note key={last.seq} e={last} />}{overruled && <Note key={overruled.seq} e={overruled} />}</div>}
      <ol className="divide-y divide-line border-t border-line max-xl:hidden" aria-label="Earlier steps">
        {earlier.filter((e) => e !== overruled).slice(0, 6).map((e) => (
          <li key={e.seq} className="flex items-start gap-2 px-4 py-2 leading-snug text-soft">
            <span className="mt-0.5">{e.status ? <StatusIcon status={e.status} size={18} /> : <Check size={18} strokeWidth={2.4} aria-hidden />}</span>{e.title}
          </li>
        ))}
      </ol>
    </section>
  )
}

function Note({ e }: { e: TraceEvent }) {
  const { gemini, answer } = voices(e)
  return (
    <div className={`p-4 ${e.overruled ? 'bg-bad text-white' : e.outcome === 'blocked' || e.outcome === 'rejected' ? 'bg-gap-tint' : ''}`}>
      <h3 className="flex items-start gap-2 text-[1.15rem] font-[700] leading-snug">{e.status && <span className="mt-0.5"><StatusIcon status={e.status} plain={e.overruled} /></span>}{e.title}</h3>
      {gemini && <p className="mt-2"><span className="font-[700]">Gemini: </span>{e.overruled ? <del className="struck [--strike:#fff]">{quoted(gemini)}</del> : quoted(gemini)}</p>}
      {answer && <p className="mt-1.5 [overflow-wrap:anywhere]"><span className="font-[700]">{e.status ? 'Rule' : 'Result'}: </span>{answer}</p>}
      {e.overruled && <p className="mt-2 flex items-center gap-1.5 font-[700]"><Gavel size={18} aria-hidden />The rule overruled Gemini</p>}
    </div>
  )
}

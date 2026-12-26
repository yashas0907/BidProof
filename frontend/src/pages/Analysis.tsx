import { ArrowRight, CircleAlert, LoaderCircle, RotateCcw } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiError, getAnalysis, retryAnalysis } from '../api'
import { ActionPlan } from '../components/ActionPlan'
import { AgentLog } from '../components/AgentLog'
import { ExportButton } from '../components/ExportButton'
import { Overview } from '../components/Overview'
import { Requirements } from '../components/Requirements'
import { RunView } from '../components/RunView'
import { StatusIcon } from '../components/Status'
import { byUrgency, daysBetween, formatDay, isRunning, navigate, plural, remember, STATUS_LABEL, VERDICT_LABEL } from '../lib'
import type { Analysis } from '../types'

const TABS = [['proof', 'Proof by clause'], ['actions', 'Action plan'], ['overview', 'Compliance matrix'], ['log', 'Agent log']] as const
type Tab = (typeof TABS)[number][0]

const TITLE = 'BidProof'
const decode = (s?: string) => { try { return s && decodeURIComponent(s) } catch { return undefined } }

export function AnalysisPage({ id, tab, clause }: { id: string; tab?: string; clause?: string }) {
  const [a, setA] = useState<Analysis | null>(null)
  const [error, setError] = useState<ApiError | null>(null)
  const [round, setRound] = useState(0)
  const watched = useRef(false) // true when the visitor saw the run, so the verdict is new to them

  const state = a && (isRunning(a) ? 'Checking' : a.readiness ? VERDICT_LABEL[a.readiness.verdict] : 'Not finished')
  useEffect(() => {
    document.title = state ? `${state} | ${TITLE}` : TITLE
    return () => { document.title = TITLE }
  }, [state])

  useEffect(() => {
    let stop = false
    let timer: ReturnType<typeof setTimeout>
    let misses = 0
    async function poll() {
      try {
        const next = await getAnalysis(id)
        if (stop) return
        misses = 0
        setA(next)
        setError(null)
        if (isRunning(next)) { watched.current = true; timer = setTimeout(poll, 600) }
        else remember(next)
      } catch (e) {
        if (stop) return
        if ((e as ApiError).status === 404 || ++misses > 8) setError(e as ApiError)
        else timer = setTimeout(poll, 1500)
      }
    }
    poll()
    return () => { stop = true; clearTimeout(timer) }
  }, [id, round])

  if (error) return <Message title={error.status === 404 ? 'This check is gone' : 'Connection lost'} text={error.status === 404 ? 'It was deleted, or it was older than the storage limit. Start a new one.' : error.message}
    action={error.status === 404 ? undefined : <button type="button" className="btn btn-primary" onClick={() => { setError(null); setRound((r) => r + 1) }}>Try again</button>} />
  if (!a) return <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6" aria-label="Loading"><div className="pulse h-40 rounded-panel bg-line" /><div className="pulse mt-6 h-96 rounded-panel bg-line" /></div>
  if (isRunning(a)) return <RunView a={a} />
  if (!a.readiness) return <Failed a={a} onRetry={() => setRound((r) => r + 1)} />
  return <Result a={a} fresh={watched.current} tab={tab} clause={decode(clause)} onRetry={() => setRound((r) => r + 1)} />
}

function Message({ title, text, action }: { title: string; text: string; action?: React.ReactNode }) {
  return (
    <div className="mx-auto max-w-2xl px-4 py-20 sm:px-6">
      <h1 className="text-3xl font-bold">{title}</h1>
      <p className="mt-3 text-lg text-soft">{text}</p>
      <div className="mt-6 flex flex-wrap gap-3">{action}<a href="#/" className="btn btn-quiet">Back to start</a></div>
    </div>
  )
}

function RetryButton({ a, onRetry }: { a: Analysis; onRetry: () => void }) {
  const [state, setState] = useState<'idle' | 'busy'>('idle')
  const [error, setError] = useState('')
  async function retry() {
    setState('busy')
    try { await retryAnalysis(a.id); onRetry() } catch (e) { setError((e as Error).message); setState('idle') }
  }
  return (
    <>
      <button type="button" className="btn btn-primary" onClick={retry} disabled={state === 'busy'}>
        {state === 'busy' ? <LoaderCircle size={18} className="animate-spin" aria-hidden /> : <RotateCcw size={18} aria-hidden />}Run it again
      </button>
      {error && <p role="alert" className="basis-full text-bad">{error}</p>}
    </>
  )
}

function Failed({ a, onRetry }: { a: Analysis; onRetry: () => void }) {
  return <Message title="The check did not finish" text={`${a.error ?? 'Something went wrong.'} No result is shown, because none was reached.${a.mode === 'live' ? ' Your files are still here, so you do not need to upload them again.' : ''}`}
    action={a.mode === 'live' ? <RetryButton a={a} onRetry={onRetry} /> : undefined} />
}

const BAND = { BID: 'bg-ok', DONT_BID: 'bg-bad', NEEDS_HUMAN_REVIEW: 'bg-ask' } as const

const SHOWN = 4

/** The mandatory clauses that stand in the way, each with its reason. A press opens the proof. */
function Blockers({ a, onOpen }: { a: Analysis; onOpen: (id: string) => void }) {
  const open = byUrgency(a).filter((x) => x.requirement.mandatory && x.finding.status !== 'supported')
  // Reasons that only list these clauses by name are left out. All others, such as a passed closing date, stay.
  const other = a.readiness!.verdict === 'BID' ? [] : a.readiness!.reasons.filter((x) => !open.some((o) => x.includes(o.requirement.title)))
  if (!open.length && !other.length) return null
  return (
    <ul className="mt-4">
      {other.map((x) => <li key={x} className="flex gap-3 py-1"><CircleAlert size={21} className="mt-0.5 shrink-0" aria-hidden />{x}</li>)}
      {open.slice(0, SHOWN).map(({ requirement: q, finding: f }) => (
        <li key={q.id}>
          <button type="button" onClick={() => onOpen(q.id)} className="group -mx-2 flex min-h-11 items-start gap-3 rounded-control px-2 py-1.5 text-left transition-colors hover:bg-white/15 focus-visible:outline-white">
            <span className="mt-0.5"><StatusIcon status={f.status} size={21} plain /></span>
            <span className="text-pretty"><strong className="underline decoration-white/50 decoration-1 underline-offset-3 group-hover:decoration-white">{q.title}</strong><span className="sr-only">, {STATUS_LABEL[f.status]}</span>. {f.explanation || 'This clause was not assessed.'}</span>
          </button>
        </li>
      ))}
      {open.length > SHOWN && <li className="py-1 pl-8">{plural(open.length - SHOWN, 'more clause', 'more clauses')} below.</li>}
    </ul>
  )
}

/** The one thing to do next. Optional steps come second, and a finished bid starts with putting it together. */
function FirstStep({ a, onPlan }: { a: Analysis; onPlan: () => void }) {
  const step = a.actions.find((x) => x.kind !== 'prepare') ?? a.actions.find((x) => !x.requirement_id) ?? a.actions[0]
  return (
    <aside className="self-start rounded-panel bg-paper p-5 text-ink" aria-labelledby="first-step">
      <h2 id="first-step" className="text-xl font-bold">{step ? 'Do this first' : 'Nothing is left to do'}</h2>
      {step && (
        <>
          <p className="mt-1 text-lg">{step.title}</p>
          {step.due && <p className="mt-1 text-soft">By <strong className="text-ink">{formatDay(step.due)}</strong>, {plural(Math.max(0, daysBetween(a.as_of, step.due)), 'day')} left</p>}
          <button type="button" onClick={onPlan} className="btn btn-primary mt-4 w-full">{a.actions.length > 2 ? `See all ${a.actions.length} steps` : a.actions.length === 2 ? 'See both steps' : 'Open the action plan'}<ArrowRight size={18} aria-hidden /></button>
        </>
      )}
      <div className={`flex flex-wrap gap-2 ${step ? 'mt-2.5' : 'mt-4'}`}>
        <ExportButton id={a.id} kind="pdf" label="Dossier (PDF)" />
        <ExportButton id={a.id} kind="csv" label="Matrix (CSV)" />
      </div>
    </aside>
  )
}

/** Every mandatory clause at a glance, in tender order. Filled means proven. */
function ClauseStrip({ a, onOpen }: { a: Analysis; onOpen: (id: string) => void }) {
  const r = a.readiness!
  return (
    <div className="grid items-center gap-x-6 gap-y-2 lg:grid-cols-[12rem_1fr]">
      <p className="leading-snug"><strong className="lg:block lg:text-2xl lg:leading-none">{r.mandatory_supported} of {r.mandatory_total}</strong> mandatory clauses proven</p>
      <ul className="grid grid-cols-4 gap-2 lg:grid-cols-[repeat(auto-fit,minmax(5.6rem,1fr))]">
        {a.requirements.filter((x) => x.mandatory).map((x) => {
          const status = a.findings.find((f) => f.requirement_id === x.id)?.status ?? 'pending'
          return (
            <li key={x.id}>
              <button type="button" onClick={() => onOpen(x.id)} title={`${x.title}: ${STATUS_LABEL[status]}`} aria-label={`Clause ${x.clause || x.id}, ${x.title}: ${STATUS_LABEL[status]}`}
                className={`flex h-11 w-full items-center justify-center gap-1.5 rounded-control border-2 font-semibold transition-colors focus-visible:outline-white ${status === 'supported' ? 'border-white bg-white text-ink hover:bg-white/85' : 'border-white/75 text-white hover:border-white hover:bg-white/15'}`}>
                <StatusIcon status={status} size={18} plain={status !== 'supported'} /><span className="truncate">{x.clause || x.id}</span>
              </button>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

function Result({ a, fresh, tab: wanted, clause, onRetry }: { a: Analysis; fresh: boolean; tab?: string; clause?: string; onRetry: () => void }) {
  const tab: Tab = TABS.find(([t]) => t === wanted)?.[0] ?? 'proof'
  const tabs = useRef<HTMLDivElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const go = useCallback((t: Tab, rid?: string, replace = false) =>
    navigate(`/a/${a.id}/${t}${rid ? `/${encodeURIComponent(rid)}` : ''}`, replace), [a.id])
  const show = useCallback((t: Tab, rid?: string) => {
    go(t, rid)
    tabs.current?.scrollIntoView({ block: 'start', behavior: 'smooth' })
  }, [go])
  const open = useCallback((rid: string) => show('proof', rid), [show])
  const plan = useCallback(() => show('actions'), [show])
  useEffect(() => {
    if (clause) tabs.current?.scrollIntoView({ block: 'start' })
    else if (fresh) { scrollTo(0, 0); heading.current?.focus({ preventScroll: true }) } // announces the verdict to screen readers
    // only when the result first appears
  }, [])
  useEffect(() => { // on a phone the tabs scroll sideways, so the chosen one is brought into view
    const chosen = document.getElementById(`tab-${tab}`)
    if (chosen?.parentElement) chosen.parentElement.scrollLeft = chosen.offsetLeft - chosen.parentElement.offsetLeft - 60
  }, [tab])
  const r = a.readiness!
  const due = a.key_dates.find((k) => k.kind === 'bid_submission')
  const left = due && daysBetween(a.as_of, due.day)

  function onKey(e: React.KeyboardEvent) {
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
    if (!step) return
    const next = TABS[(TABS.findIndex(([t]) => t === tab) + step + TABS.length) % TABS.length][0]
    go(next, undefined, true)
    document.getElementById(`tab-${next}`)?.focus()
  }

  return (
    <>
      <section className={`${BAND[r.verdict]} ${fresh ? 'stroke stroke-slow' : ''} text-white`} aria-labelledby="verdict">
        <div className="mx-auto grid max-w-7xl gap-x-14 gap-y-6 px-4 py-8 sm:px-6 lg:grid-cols-[1fr_23rem]">
          <div>
            <h1 id="verdict" ref={heading} tabIndex={-1} className="outline-none text-[2.9rem] font-bold leading-none sm:text-[3.6rem]">{VERDICT_LABEL[r.verdict]}</h1>
            <p className="mt-3 max-w-[70ch] text-xl"><strong className="font-semibold">{r.headline}.</strong>{due && left !== undefined && left >= 0 && <> Bids close {formatDay(due.day)}, {plural(left, 'day')} left.</>}</p>
            <Blockers a={a} onOpen={open} />
          </div>
          <FirstStep a={a} onPlan={plan} />
          <div className="lg:col-span-2"><ClauseStrip a={a} onOpen={open} /></div>
        </div>
      </section>
      {(a.synthetic || a.status === 'partial') && (
        <div className="border-b border-line bg-paper">
          <div className="mx-auto max-w-7xl space-y-3 px-4 py-3 sm:px-6">
            {a.synthetic && <p className="text-soft"><strong className="text-ink">Fictional sample data.</strong> {a.mode === 'recorded' ? `Model answers recorded from a live run on ${formatDay(a.recorded_on!)}. All checks ran again just now.` : 'This was a live run.'} Judged as of {formatDay(a.as_of)}.</p>}
            {a.status === 'partial' && (
              <div className="flex flex-wrap items-center gap-3">
                <p className="flex flex-1 gap-2 text-gap"><CircleAlert size={20} className="mt-0.5 shrink-0" aria-hidden />The agent could not finish, so fixed rules settled the remaining clauses. See the agent log for the cause.</p>
                <RetryButton a={a} onRetry={onRetry} />
              </div>
            )}
          </div>
        </div>
      )}
      <div ref={tabs} className="mx-auto max-w-7xl -scroll-mt-4 px-4 pb-16 pt-6 sm:px-6">
        <div role="tablist" aria-label="Result" onKeyDown={onKey} className="mb-5 flex gap-1 overflow-x-auto overflow-y-hidden border-b [scrollbar-width:none] border-[#bcc6d3]">
          {TABS.map(([t, label]) => (
            <button key={t} id={`tab-${t}`} role="tab" type="button" aria-selected={tab === t} aria-controls="result-panel" tabIndex={tab === t ? 0 : -1} onClick={() => go(t)}
              className={`-mb-px min-h-11 whitespace-nowrap border-b-[3px] px-3.5 text-lg focus-visible:-outline-offset-2 ${tab === t ? 'border-stamp font-bold text-stamp' : 'border-transparent text-soft hover:text-ink'}`}>{label}</button>
          ))}
        </div>
        <div id="result-panel" role="tabpanel" aria-labelledby={`tab-${tab}`}>
          {tab === 'overview' && <Overview a={a} onOpen={open} />}
          {tab === 'proof' && <Requirements a={a} selected={clause} onSelect={(rid) => go('proof', rid, true)} onPlan={plan} />}
          {tab === 'actions' && <ActionPlan a={a} onOpen={open} />}
          {tab === 'log' && <AgentLog a={a} />}
        </div>
      </div>
    </>
  )
}

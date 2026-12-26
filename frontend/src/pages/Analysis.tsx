import { CircleAlert, Download, LoaderCircle, RotateCcw } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiError, exportUrl, getAnalysis, retryAnalysis } from '../api'
import { ActionPlan } from '../components/ActionPlan'
import { AgentLog } from '../components/AgentLog'
import { Overview } from '../components/Overview'
import { Requirements } from '../components/Requirements'
import { RunView } from '../components/RunView'
import { StatusIcon } from '../components/Status'
import { daysBetween, formatDay, isRunning, navigate, plural, remember, STATUS_LABEL, VERDICT_LABEL } from '../lib'
import type { Analysis } from '../types'

const TABS = [['overview', 'Overview'], ['proof', 'Clause by clause'], ['actions', 'Action plan'], ['log', 'Agent log']] as const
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

/** Every mandatory clause at a glance, in tender order. Filled means proven. */
function ClauseStrip({ a, onOpen }: { a: Analysis; onOpen: (id: string) => void }) {
  const r = a.readiness!
  return (
    <div className="lg:col-span-2">
      <p className="text-lg"><strong>{r.mandatory_supported} of {r.mandatory_total}</strong> mandatory clauses proven</p>
      <ul className="mt-2 grid grid-cols-4 gap-2 lg:grid-cols-[repeat(auto-fit,minmax(5.6rem,1fr))]">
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
  const tab: Tab = TABS.find(([t]) => t === wanted)?.[0] ?? 'overview'
  const tabs = useRef<HTMLDivElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const go = useCallback((t: Tab, rid?: string, replace = false) =>
    navigate(`/a/${a.id}/${t}${rid ? `/${encodeURIComponent(rid)}` : ''}`, replace), [a.id])
  const open = useCallback((rid: string) => {
    go('proof', rid)
    tabs.current?.scrollIntoView({ block: 'start', behavior: 'smooth' })
  }, [go])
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
        <div className="mx-auto grid max-w-7xl gap-x-12 gap-y-6 px-4 py-9 sm:px-6 lg:grid-cols-[1fr_auto]">
          <div>
            <h1 id="verdict" ref={heading} tabIndex={-1} className="outline-none text-[2.9rem] font-bold leading-none sm:text-[3.6rem]">{VERDICT_LABEL[r.verdict]}</h1>
            <p className="mt-3 text-xl font-semibold">{r.headline}</p>
            <ul className="mt-3 max-w-[78ch] list-disc space-y-1 pl-5 marker:text-white/70">{r.reasons.map((x) => <li key={x}>{x}</li>)}</ul>
          </div>
          <div className="flex flex-col justify-between gap-5 lg:items-end lg:text-right">
            <p className="text-lg">
              {due && <>Bids close <strong>{formatDay(due.day)}</strong>{left !== undefined && left >= 0 && <><br />{plural(left, 'day')} left</>}</>}
            </p>
            <div className="flex flex-wrap gap-2">
              <a href={exportUrl(a.id, 'pdf')} className="btn bg-white text-ink hover:bg-mark" download><Download size={18} aria-hidden />Dossier (PDF)</a>
              <a href={exportUrl(a.id, 'csv')} className="btn border border-white/70 text-white hover:bg-white hover:text-ink" download>Matrix (CSV)</a>
            </div>
          </div>
          <ClauseStrip a={a} onOpen={open} />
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
      <div ref={tabs} className="mx-auto max-w-7xl scroll-mt-2 px-4 pb-16 pt-6 sm:px-6">
        <div role="tablist" aria-label="Result" onKeyDown={onKey} className="mb-6 flex gap-1 overflow-x-auto overflow-y-hidden [scrollbar-width:none] border-b border-[#bcc6d3]">
          {TABS.map(([t, label]) => (
            <button key={t} id={`tab-${t}`} role="tab" type="button" aria-selected={tab === t} aria-controls="result-panel" tabIndex={tab === t ? 0 : -1} onClick={() => go(t)}
              className={`-mb-px min-h-11 whitespace-nowrap border-b-[3px] px-3.5 text-lg focus-visible:-outline-offset-2 ${tab === t ? 'border-stamp font-bold text-stamp' : 'border-transparent text-soft hover:text-ink'}`}>{label}</button>
          ))}
        </div>
        <div id="result-panel" role="tabpanel" aria-labelledby={`tab-${tab}`}>
          {tab === 'overview' && <Overview a={a} onOpen={open} />}
          {tab === 'proof' && <Requirements a={a} selected={clause} onSelect={(rid) => go('proof', rid, true)} />}
          {tab === 'actions' && <ActionPlan a={a} onOpen={open} />}
          {tab === 'log' && <AgentLog a={a} />}
        </div>
      </div>
    </>
  )
}

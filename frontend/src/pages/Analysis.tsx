import { CircleAlert, LoaderCircle, RotateCcw } from 'lucide-react'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ApiError, getAnalysis, retryAnalysis } from '../api'
import { ActionPlan } from '../components/ActionPlan'
import { AgentLog } from '../components/AgentLog'
import { Proof } from '../components/Proof'
import { RunView } from '../components/RunView'
import { VERDICT_LOOK } from '../components/Status'
import { Verdict } from '../components/Verdict'
import { formatDay, isRunning, LATE, navigate, remember, useLate, VERDICT_LABEL } from '../lib'
import type { Analysis } from '../types'

const TABS = [['verdict', 'Verdict'], ['proof', 'Proof'], ['actions', 'Action plan'], ['log', 'Agent record']] as const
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

  const late = useLate(!a && !error)

  if (error) return <Message title={error.status === 404 ? 'This check is gone' : 'Connection lost'} text={error.status === 404 ? 'It was deleted, or the server has cleared it. Checks are kept for a day at most. Start a new one.' : error.message}
    action={error.status === 404 ? <a href="#/new" className="btn btn-primary">Check a tender</a> : <button type="button" className="btn btn-primary" onClick={() => { setError(null); setRound((r) => r + 1) }}>Try again</button>} />
  if (!a) return <div className="on-desk flex-1" role="status" aria-label="Loading"><div className="wrap py-8">{late && <p className="mb-6 text-lg">{LATE}</p>}<div className="pulse h-16 max-w-2xl rounded-sheet bg-white/15" /><div className="pulse mt-6 h-96 rounded-sheet bg-white/15" /></div></div>
  if (isRunning(a)) return <RunView a={a} />
  if (!a.readiness) return <Failed a={a} onRetry={() => setRound((r) => r + 1)} />
  return <Result a={a} fresh={watched.current} tab={tab} clause={decode(clause)} onRetry={() => setRound((r) => r + 1)} />
}

function Message({ title, text, action }: { title: string; text: string; action?: React.ReactNode }) {
  return (
    <div role="alert" className="wrap py-16 lg:py-24">
      <h1 className="display text-[clamp(2.9rem,6vw,4.8rem)]">{title}</h1>
      <p className="mt-4 max-w-[62ch] text-[1.2rem] text-soft">{text}</p>
      <div className="mt-7 flex flex-wrap gap-3">{action}<a href="#/" className="btn btn-quiet">Back to start</a></div>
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

function Result({ a, fresh, tab: wanted, clause, onRetry }: { a: Analysis; fresh: boolean; tab?: string; clause?: string; onRetry: () => void }) {
  const tab: Tab = TABS.find(([t]) => t === wanted)?.[0] ?? 'verdict'
  const heading = useRef<HTMLHeadingElement>(null)
  const first = useRef(true)
  const go = useCallback((t: Tab, rid?: string, replace = false) =>
    navigate(`/a/${a.id}/${t}${rid ? `/${encodeURIComponent(rid)}` : ''}`, replace), [a.id])
  const open = useCallback((rid: string) => go('proof', rid), [go])
  const plan = useCallback(() => go('actions'), [go])
  useLayoutEffect(() => { if (!first.current) scrollTo(0, 0); first.current = false }, [tab])
  useEffect(() => {
    if (fresh) { scrollTo(0, 0); heading.current?.focus({ preventScroll: true }) } // announces the verdict to screen readers
    // only when the result first appears
  }, [])
  const { verdict } = a.readiness!
  const { icon: Icon, text } = VERDICT_LOOK[verdict]
  const note = a.synthetic && <><strong className="font-[660] text-ink">Fictional sample</strong>, judged as of {formatDay(a.as_of)}. {a.mode === 'recorded' ? 'Recorded Gemini answers, checked again just now.' : 'This was a live run.'}</>

  function onKey(e: React.KeyboardEvent) {
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
    if (!step) return
    const next = TABS[(TABS.findIndex(([t]) => t === tab) + step + TABS.length) % TABS.length][0]
    go(next, undefined, true)
    document.getElementById(`tab-${next}`)?.focus()
  }

  return (
    <>
      {/* From 64 rem the tabs lie in the page header, beside the logo, and leave the height to the proof. */}
      <div className="sticky top-0 z-30 border-b border-line bg-sheet lg:pointer-events-none lg:-mt-16 lg:border-transparent lg:bg-transparent short:-mt-14">
        <div className="wrap flex items-center">
          <div role="tablist" aria-label="Result" onKeyDown={onKey} className="-ml-2.5 flex overflow-x-auto [scrollbar-width:none] sm:-ml-3.5 lg:pointer-events-auto lg:ml-[7.6rem]">
            {TABS.map(([t, label]) => (
              <button key={t} id={`tab-${t}`} role="tab" type="button" aria-selected={tab === t} aria-controls="result-panel" tabIndex={tab === t ? 0 : -1} onClick={() => go(t)}
                className={`relative flex min-h-12 items-center gap-2 whitespace-nowrap px-2.5 text-[1.05rem] font-[640] focus-visible:-outline-offset-2 sm:px-3.5 sm:text-[1.12rem] lg:min-h-[calc(4rem-1px)] lg:focus-visible:outline-white short:min-h-[calc(3.5rem-1px)] ${tab === t ? 'text-ink lg:text-white' : 'text-soft hover:text-press lg:text-desk-soft lg:hover:text-white'}`}>
                {label}{t === 'verdict' && tab !== t && <span aria-hidden className={`flex items-center gap-1 rounded-[4px] py-px pl-1 pr-1.5 text-[0.95rem] font-[700] max-sm:hidden lg:bg-white ${text}`}><Icon size={16} strokeWidth={2.4} />{VERDICT_LABEL[verdict]}</span>}
                {tab === t && <span aria-hidden className="absolute inset-x-2.5 bottom-0 h-1 bg-press sm:inset-x-3.5 lg:bg-white" />}
              </button>
            ))}
          </div>
        </div>
      </div>
      {tab === 'verdict' && note && <p className="wrap pt-3 text-[0.95rem] text-soft">{note}</p>}
      {a.status === 'partial' && (
        <div className="bg-gap-tint">
          <div className="wrap flex flex-wrap items-center gap-3 py-3">
            <p className="flex flex-1 basis-72 gap-2 text-gap"><CircleAlert size={20} className="mt-0.5 shrink-0" aria-hidden />The agent could not finish, so fixed rules settled the remaining clauses. See the agent record for the cause.</p>
            <RetryButton a={a} onRetry={onRetry} />
          </div>
        </div>
      )}
      <div id="result-panel" role="tabpanel" aria-labelledby={`tab-${tab}`} className="flex-1">
        {tab === 'verdict' && <Verdict a={a} fresh={fresh} heading={heading} onOpen={open} onPlan={plan} />}
        {tab === 'proof' && <Proof a={a} selected={clause} onSelect={(rid) => go('proof', rid, true)} onPlan={plan} />}
        {tab === 'actions' && <ActionPlan a={a} onOpen={open} />}
        {tab === 'log' && <AgentLog a={a} />}
      </div>
    </>
  )
}

import { ArrowRight, CircleAlert, LoaderCircle, Play, Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { ApiError, deleteAnalysis, getSamples, runSample } from '../api'
import { Claim, Reach, Result } from '../components/RuleCheck'
import { LINE, reach, Stroke, VERDICT_LOOK } from '../components/Status'
import { bend, type Tie, Ties } from '../components/Ties'
import illustration from '../illustration.json'
import { forget, formatDay, LATE, navigate, readRecent, useLate, VERDICT_LABEL } from '../lib'
import type { Health, Measure, Sample, Status } from '../types'

// Both come from the recorded check of the sample business, word for word and number for number.
const TURNOVER: Measure = { unit: 'inr', have: 3773333, need: 5000000, have_text: '₹37,73,333 average', need_text: '₹50,00,000 required', gap_text: '₹12,26,667 short' }
const CERTIFICATE: Measure = { unit: 'days', have: 15, need: 27, have_text: 'Valid until 10 Jan 2027', need_text: 'Bids close 22 Jan 2027', gap_text: '12 days short' }

/** The result of every mandatory clause in tender order: proven, not met, evidence missing, needs review. */
const RESULTS: Record<string, string> = { gaps: 'PPNMRNPP', unclear: 'PPPPRPPP', ready: 'PPPPPPPP' }
const LETTER: Record<string, Status> = { P: 'supported', N: 'not_met', M: 'missing_evidence', R: 'needs_review' }
/** How far the proof reaches for the two clauses a rule measured, by their place in the list above. */
const SHARE: Record<string, Record<number, number>> = { gaps: { 2: reach(TURNOVER)!, 5: reach(CERTIFICATE)! } }
const proven = (id: string) => [...RESULTS[id]].filter((x) => x === 'P').length

export function Home({ health, toSamples }: { health: Health | null; toSamples: boolean }) {
  const [samples, setSamples] = useState<Sample[] | null>(null)
  const [starting, setStarting] = useState<string | null>(null)
  const [live, setLive] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => { getSamples().then(setSamples, (e: Error) => setError(e.message)) }, [])
  useEffect(() => { if (toSamples) document.getElementById('sample-checks')?.scrollIntoView({ block: 'start' }) }, [toSamples])

  async function start(scenario: string, mode: 'live' | 'recorded', then = '') {
    setStarting(`${scenario}:${mode}${then}`)
    setError('')
    try {
      navigate(`/a/${(await runSample(scenario, mode)).id}${then}`)
    } catch (e) {
      setError((e as Error).message)
      setStarting(null)
    }
  }

  const late = useLate(starting !== null || (samples === null && !error))
  const alert = error ? <p role="alert" className="mt-4 flex gap-2 rounded-control bg-bad-tint p-3 text-bad"><CircleAlert size={20} className="mt-0.5 shrink-0" aria-hidden />{error}</p>
    : late && <p className="mt-4 flex gap-2 rounded-control bg-press-tint p-3 text-ink"><LoaderCircle size={20} className="mt-0.5 shrink-0 animate-spin" aria-hidden />{LATE}</p>
  return (
    <>
      <section className="on-desk pb-14 pt-5 lg:pb-16 lg:pt-7 short:pt-3">
        <div className="wrap relative isolate">
          <Ties ties={HERO} />
          <div className="hero-cols grid items-end gap-y-6 lg:max-xl:items-start">
            <h1 className="display text-[clamp(4.1rem,min(8.5vw,14.2vh),8rem)] leading-[1.04]">Ready to bid?{' '}<br />
              <span data-tie="prove" className="relative isolate -ml-[0.06em] inline-block px-[0.09em] pb-[0.04em] text-ink"><span aria-hidden className="stroke chisel absolute inset-0 -z-10 ink-mark" />Prove it.</span>
            </h1>
            <span aria-hidden className="hidden lg:block" />
            <div className="lg:pb-1">
              <p className="max-w-[46ch] text-[1.3rem] leading-[1.36]">
                BidProof is an AI agent for India’s small businesses. It checks your papers against every clause of a government tender, and marks the exact words that decide each one.
              </p>
              <div className="mt-5 flex flex-wrap gap-3">
                <button type="button" className="btn btn-light min-h-12 px-5 text-lg" disabled={starting !== null} onClick={() => start('gaps', 'recorded')}>
                  {starting === 'gaps:recorded' ? <LoaderCircle size={19} className="animate-spin" aria-hidden /> : <Play size={18} aria-hidden />}Watch a sample check
                </button>
                <a href="#/new" className="btn btn-ghost min-h-12 px-4 text-lg">Check my own tender</a>
              </div>
              {error ? alert : <p role="status" className="mt-2.5 text-desk-soft">{late ? LATE : 'The sample takes ten seconds. No sign-up.'}</p>}
            </div>
          </div>
          <Chain />
        </div>
      </section>

      <section className="on-desk py-14 lg:py-20" aria-labelledby="rules">
        <div className="wrap">
          <h2 id="rules" className="display text-[clamp(2.9rem,5.6vw,5.2rem)]">Gemini proposes.{' '}<br className="lg:hidden" />The rules decide.</h2>
          <p className="mt-4 max-w-[78ch] text-[1.2rem] leading-snug text-desk-soft">
            Gemini reads the pages and chooses each step. Fixed rules check every quotation, sum and date, and only they set a result. In this recorded check of a fictional business, the two disagreed.
          </p>
          <Overruled>
            <button type="button" className="btn btn-light mt-4" disabled={starting !== null} onClick={() => start('gaps', 'recorded', '/proof/3.5')}>
              {starting === 'gaps:recorded/proof/3.5' ? 'Opening…' : 'See the full proof'}<ArrowRight size={17} aria-hidden />
            </button>
          </Overruled>
        </div>
      </section>

      <section id="sample-checks" className="wrap py-14 lg:py-20" aria-labelledby="samples">
        <div className="flex flex-wrap items-end justify-between gap-x-16 gap-y-6">
          <div>
            <h2 id="samples" className="display text-[clamp(2.9rem,5.6vw,5.2rem)]">Three checks,{' '}<br className="sm:hidden" />three answers</h2>
            <p className="mt-3 max-w-[60ch] text-[1.2rem] leading-snug text-soft">One tender, eight mandatory clauses. The tender and both businesses are fictional.</p>
          </div>
          <Mode live={live} onChange={setLive} available={!!health?.live_available} />
        </div>
        {alert}
        <ul className="mt-9 grid gap-x-6 gap-y-6 lg:grid-cols-3 lg:grid-rows-[auto_auto_1fr_auto]">
          {samples === null && !error && [0, 1, 2].map((i) => <li key={i} className="pulse h-72 rounded-sheet bg-line lg:row-span-4" />)}
          {samples?.map((s) => <Outcome key={s.id} s={s} live={live} starting={starting} onStart={() => start(s.id, live ? 'live' : 'recorded')} />)}
        </ul>
      </section>
      <RecentList />
    </>
  )
}

/** Replay or call Gemini now: one choice for all three samples, with what it means. */
function Mode({ live, onChange, available }: { live: boolean; onChange: (live: boolean) => void; available: boolean }) {
  const option = (value: boolean, label: string, disabled = false) => (
    <label className={`relative flex min-h-11 items-center justify-center rounded-[6px] px-4 font-[640] has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-press ${live === value ? 'bg-ink text-white' : disabled ? 'text-soft' : 'cursor-pointer hover:text-press'}`}>
      <input type="radio" name="mode" className="absolute inset-0 size-full cursor-[inherit] opacity-0" checked={live === value} disabled={disabled} onChange={() => onChange(value)} />{label}
    </label>
  )
  return (
    <fieldset className="w-full lg:w-[26rem]">
      <legend className="sr-only">How to run a sample</legend>
      <div className="grid grid-cols-2 rounded-control border border-[#a5a194] bg-sheet p-[3px]">{option(false, 'Recorded run')}{option(true, 'Live run', !available)}</div>
      <p className="mt-2 min-h-[2.9em] leading-snug text-soft" aria-live="polite">
        {live ? 'Gemini reads the files now. One to three minutes, longer when it is busy.'
          : `Replays Gemini’s saved answers and runs every check again. Ten seconds.${available ? '' : ' A live run needs a Gemini key on this server.'}`}
      </p>
    </fieldset>
  )
}

/** One sample as one column. The four rows are shared by all three, so verdicts, strokes, text and buttons line up. */
function Outcome({ s, live, starting, onStart }: { s: Sample; live: boolean; starting: string | null; onStart: () => void }) {
  const { icon: Icon, text } = VERDICT_LOOK[s.verdict]
  const marks = [...(RESULTS[s.id] ?? '')]
  return (
    <li className="sheet grid gap-y-0 p-5 shadow-slip sm:p-6 lg:row-span-4 lg:grid-rows-subgrid">
      <p className={`display stamped flex items-center gap-2 whitespace-nowrap py-2 ${text} text-[clamp(2.1rem,3vw,2.9rem)]`}><Icon size={32} strokeWidth={2.4} className="shrink-0" aria-hidden />{VERDICT_LABEL[s.verdict]}</p>
      <div className="mt-3">
        {marks.length > 0 && (
          <>
            <div aria-hidden className="flex h-6 gap-1">{marks.map((x, i) => <span key={i} className="flex-1"><Stroke status={LETTER[x]} share={SHARE[s.id]?.[i]} /></span>)}</div>
            <p className="mt-2 font-[680]">{proven(s.id)} of {marks.length} clauses proven</p>
          </>
        )}
      </div>
      <div className="mt-4 border-t border-line pt-3.5">
        <h3 className="heading text-[1.5rem]">{s.title}</h3>
        <p className="mt-1.5 text-soft">{s.story}</p>
      </div>
      <button type="button" className="btn btn-primary mt-4 w-full" disabled={(!live && !s.recorded) || starting !== null} onClick={onStart} aria-label={`${live ? 'Start a live run' : 'Play the recorded run'}: ${s.title}`}>
        {starting?.startsWith(`${s.id}:`) ? <><LoaderCircle size={18} className="animate-spin" aria-hidden />Opening…</> : <><Play size={16} aria-hidden />{live ? 'Start a live run' : 'Play the recorded run'}</>}
      </button>
    </li>
  )
}

const YELLOW = { color: LINE.supported, width: 6 }

/** The line leaves the headline, runs through the tender's words, gathers the three yearly figures, and lands where the proof ends. */
const HERO: Tie[] = [
  { ...YELLOW, id: 'prove', delay: 100, path: (at) => {
    const [from, to, wide] = [at('prove'), at('ask'), at('gutter')]
    const x = from && to ? Math.max(to.left + 26, from.right + 30) : 0
    return wide && from && to ? bend([[from.right - 3, from.y], [x, from.y], [x, to.top + 2]], 26) : null
  } },
  { ...YELLOW, id: 'ask', delay: 480, path: (at) => {
    const [from, wide, end] = [at('ask'), at('gutter'), at('reach')]
    return from && wide && end ? bend([[from.right - 1, from.y], [end.right, from.y], [end.right, end.top + 1]]) : null
  } },
  ...[0, 1, 2].map((i): Tie => ({ ...YELLOW, id: `show-${i}`, delay: 560 + i * 40, path: (at) => {
    const [from, wide, end] = [at(`show-${i}`), at('gutter'), at('reach')]
    return from && wide && end ? bend([[from.left + 1, from.y], [end.right, from.y], [end.right, end.top + 1]]) : null
  } })),
]

/** One clause of the sample check. The columns are set so that the line drops straight to the point the proof reaches. */
function Chain() {
  return (
    <div className="mt-9 short:mt-6">
      <div className="hero-cols grid items-start">
        <Paper title="The tender asks for" pages={5}><div className="[&>div]:max-sm:-ml-[90%] [&>div]:max-sm:w-[190%]"><Excerpt of="clause" tie="ask" after={340} alt="Clause 3.2 of the sample tender, with ‘minimum average annual turnover of Rs. 50,00,000’ marked" /></div></Paper>
        <div className="ml-9 h-6 w-[6px] bg-mark lg:hidden" aria-hidden />
        <div data-tie="gutter" className="hidden self-stretch lg:block" aria-hidden />
        <Paper title="The business shows" pages={2}><Excerpt of="evidence" tie="show" after={420} alt="Turnover certificate of the sample business, with Rs. 36,80,000, Rs. 41,20,000 and Rs. 35,20,000 marked" /></Paper>
      </div>
      <div className="ml-9 h-6 w-[6px] bg-mark lg:hidden" aria-hidden />
      <div className="grid gap-y-3 lg:mt-9 lg:grid-cols-[77.9fr_22.1fr] short:mt-7">
        <Reach status="not_met" m={TURNOVER} note="Clause 3.2 of the sample, drawn to scale." />
        <Result status="not_met" className="lg:px-4"><p className="leading-snug">Found before the bid, not after it.</p></Result>
      </div>
    </div>
  )
}

/** Two dates on two real papers, each dropped to its place on one scale. What lies between them strikes out Gemini's claim. */
const OVERRULE: Tie[] = [
  { ...YELLOW, id: 'until', delay: 160, path: (at) => {
    const [from, wide, end] = [at('until'), at('lane'), at('reach')]
    return from && wide && end ? bend([[from.right - 1, from.y], [end.right, from.y], [end.right, end.top + 1]]) : null
  } },
  { ...YELLOW, id: 'closing', delay: 240, path: (at) => {
    const [from, wide, end] = [at('closing'), at('lane'), at('lack')]
    return from && wide && end ? bend([[end.right - 3, from.bottom - 2], [end.right - 3, end.top + 1]]) : null
  } },
  { id: 'overrule', color: LINE.not_met, width: 4, delay: 640, path: (at) => {
    const [lack, claim, lane] = [at('lack'), at('claim-end'), at('lane')]
    if (!lack || !claim) return null
    const x = lane ? lane.x : lack.right - 11 // on a phone the line runs up beside the papers
    return bend([[x, lack.top + 1], [x, claim.y + 1], [claim.right - 2, claim.y + 1]])
  } },
]

function Overruled({ children }: { children: React.ReactNode }) {
  return (
    <div className="relative isolate mt-9 lg:mt-11">
      <Ties ties={OVERRULE} />
      <div className="max-lg:pr-9"><Claim says="“A valid ISO 9001 certificate is provided.”" overruled status="not_met" className="mt-1 text-[1.5rem] font-[560] sm:text-[1.65rem] lg:text-[clamp(1.25rem,2.05vw,1.65rem)]" /></div>
      <div className="mt-5 grid items-start max-lg:pr-9 lg:grid-cols-[36.4fr_10fr_53.6fr]">
        <Paper title="The certificate says"><Excerpt of="certificate" tie="until" after={0} alt="ISO certificate of the sample business: valid until 10 January 2027" /></Paper>
        <div className="ml-9 h-6 w-[6px] bg-mark lg:hidden" aria-hidden />
        <div className="hidden self-stretch lg:block" aria-hidden><div data-tie="lane" className="ml-[66%] h-full w-px" /></div>
        <Paper title="The tender says" pages={5}><div className="[&>div]:max-sm:-ml-[58%] [&>div]:max-sm:w-[158%]"><Excerpt of="closing" tie="closing" after={80} alt="Schedule of the sample tender: last date and time for submission of bids 22 January 2027, 3:00 PM" /></div></Paper>
      </div>
      <div className="ml-9 h-6 w-[6px] bg-mark lg:hidden" aria-hidden />
      <div className="grid gap-y-3 lg:mt-9 lg:grid-cols-[71fr_29fr]">
        <Reach status="not_met" m={CERTIFICATE} note="Counted from 26 Dec 2026, the day of the check." />
        <Result status="not_met"><p className="leading-snug">The certificate runs out before bids close, so the bid would fail on this clause.</p>{children}</Result>
      </div>
    </div>
  )
}

function Paper({ title, pages = 1, children }: { title: string; pages?: number; children: React.ReactNode }) {
  return (
    <section className={`sheet pb-2.5 ${pages > 1 ? 'stack' : 'shadow-sheet'}`} aria-label={title}>
      <h3 className="px-4 pb-1.5 pt-3 text-[1.05rem] font-[700]">{title}</h3>
      <div className="overflow-hidden px-1.5">{children}</div>
    </section>
  )
}

/** A real page excerpt. The browser draws the marks from positions the citation check computed. */
function Excerpt({ of, alt, after, tie }: { of: keyof typeof illustration; alt: string; after: number; tie?: string }) {
  const { src, width, height, boxes } = illustration[of]
  return (
    <div className="relative">
      <img src={src} width={width} height={height} alt={alt} className="w-full mix-blend-multiply" />
      {boxes.map((b, i) => (
        <span key={i} aria-hidden data-tie={tie && (boxes.length > 1 ? `${tie}-${i}` : tie)} className="stroke chisel ink-mark absolute mix-blend-multiply"
          style={{ left: `${b.x * 100}%`, top: `${b.y * 100}%`, width: `${b.w * 100}%`, height: `${b.h * 100}%`, animationDelay: `${after + i * 90}ms` }} />
      ))}
    </div>
  )
}

function RecentList() {
  const [items, setItems] = useState(readRecent)
  const [error, setError] = useState('')
  if (!items.length) return null
  async function remove(id: string) {
    try {
      await deleteAnalysis(id)
    } catch (e) {
      if (!(e instanceof ApiError && e.status === 404)) return setError((e as Error).message)
    }
    forget(id)
    setItems(readRecent())
  }
  return (
    <section className="wrap py-12" aria-labelledby="recent">
      <h2 id="recent" className="heading text-[1.8rem]">Recent checks in this browser</h2>
      {error && <p role="alert" className="mt-2 text-bad">{error}</p>}
      <ul className="mt-4 divide-y divide-line border-y border-line">
        {items.map((r) => (
          <li key={r.id} className="flex items-center gap-3 py-2">
            <a href={`#/a/${r.id}`} className="min-w-0 flex-1 hover:text-press hover:underline">
              <span className="block truncate font-[660]">{r.label}</span>
              <span className="block truncate text-[0.95rem] text-soft">{[r.vendor, formatDay(r.at)].filter(Boolean).join(', ')}</span>
            </a>
            <span className={`shrink-0 font-[660] ${r.verdict ? VERDICT_LOOK[r.verdict].text : 'text-soft'}`}>{r.verdict ? VERDICT_LABEL[r.verdict] : 'No result'}</span>
            <button type="button" onClick={() => remove(r.id)} className="grid size-11 place-items-center rounded-control text-soft hover:bg-bad-tint hover:text-bad" aria-label={`Delete ${r.label}`}>
              <Trash2 size={18} aria-hidden />
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}

import { ArrowRight, CircleAlert, CircleCheck, CircleX, LoaderCircle, Play, Scale, Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { ApiError, deleteAnalysis, getSamples, runSample } from '../api'
import { forget, formatDay, navigate, readRecent, VERDICT_LABEL } from '../lib'
import type { Health, Sample, VerdictCode } from '../types'
import { StatusTag } from '../components/Status'
import illustration from '../illustration.json'

const VERDICT_LOOK = {
  BID: { icon: CircleCheck, tone: 'text-ok' }, DONT_BID: { icon: CircleX, tone: 'text-bad' }, NEEDS_HUMAN_REVIEW: { icon: Scale, tone: 'text-ask' },
} satisfies Record<VerdictCode, unknown>

export function Home({ health, toSamples }: { health: Health | null; toSamples: boolean }) {
  const [samples, setSamples] = useState<Sample[] | null>(null)
  const [starting, setStarting] = useState<string | null>(null)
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

  return (
    <>
      <section className="mx-auto grid max-w-7xl items-center gap-x-14 gap-y-10 px-4 py-12 sm:px-6 lg:grid-cols-[1fr_1.08fr] lg:py-18">
        <div>
          <h1 className="text-[2.9rem] font-bold leading-[1.04] sm:text-[4.4rem]">Can you bid?<br />See the proof.</h1>
          <p className="mt-5 max-w-[54ch] text-xl text-soft">
            BidProof is an AI agent for India’s small businesses. It checks your documents against a government tender, clause by clause, and marks the exact words behind every answer. You find the missing paper before it costs you the bid.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <button type="button" className="btn btn-primary min-h-12 px-5 text-lg" disabled={starting !== null} onClick={() => start('gaps', 'recorded')}>
              {starting === 'gaps:recorded' ? <LoaderCircle size={19} className="animate-spin" aria-hidden /> : <Play size={18} aria-hidden />}Watch a sample check
            </button>
            <a href="#/new" className="btn btn-quiet min-h-12 px-5 text-lg">Check my own tender</a>
          </div>
          <p className="mt-4 text-soft">Takes about ten seconds. No sign-up.</p>
          {error && <p role="alert" className="mt-4 flex gap-2 text-bad"><CircleAlert size={20} className="mt-0.5 shrink-0" aria-hidden />{error}</p>}
        </div>
        <Illustration />
      </section>

      <section className="bg-stamp text-white" aria-labelledby="rules">
        <div className="mx-auto grid max-w-7xl gap-x-14 gap-y-8 px-4 py-14 sm:px-6 lg:grid-cols-[1fr_1.3fr] lg:py-20">
          <div>
            <h2 id="rules" className="text-4xl font-bold leading-tight">The agent proposes. The rules decide.</h2>
            <p className="mt-4 max-w-[52ch] text-lg text-[#dfe6fb]">
              Gemini reads the pages and chooses each step. Fixed rules check every quotation, sum and date, and they set every result. When the two disagree, you see it.
            </p>
          </div>
          <div>
            <dl className="space-y-6">
              <div>
                <dt className="text-[#dfe6fb]">The agent said</dt>
                <dd className="mt-1 text-2xl leading-snug sm:text-3xl"><del className="decoration-[#ffb4ae] decoration-3">“A valid ISO 9001 certificate is provided.”</del></dd>
              </div>
              <div>
                <dt className="text-[#dfe6fb]">The certificate says</dt>
                <dd className="mt-1.5 text-2xl font-semibold leading-snug sm:text-3xl"><mark className="box-decoration-clone bg-mark px-1.5 text-ink">Valid until 10 January 2027</mark></dd>
              </div>
              <div>
                <dt className="text-[#dfe6fb]">The rule found</dt>
                <dd className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-2 text-2xl leading-snug sm:text-3xl">Bids close 12 days later.<StatusTag status="not_met" /></dd>
              </div>
            </dl>
            <div className="mt-8 flex flex-wrap items-center gap-x-5 gap-y-3">
              <button type="button" className="btn bg-white text-ink hover:not-disabled:bg-[#dfe6fb] focus-visible:outline-white" disabled={starting !== null} onClick={() => start('gaps', 'recorded', '/proof/3.5')}>
                {starting === 'gaps:recorded/proof/3.5' ? 'Opening…' : 'See it on the page'}<ArrowRight size={18} aria-hidden />
              </button>
              <span className="text-[#dfe6fb]">From a recorded run on fictional data.</span>
            </div>
          </div>
        </div>
      </section>

      <section id="sample-checks" className="mx-auto max-w-7xl px-4 pb-14 pt-14 sm:px-6 lg:pt-18" aria-labelledby="samples">
        <h2 id="samples" className="text-3xl font-bold">Three sample checks, three different answers</h2>
        <p className="mt-1 max-w-[70ch] text-soft">
          The tender and both businesses are fictional. A recorded run replays Gemini’s saved answers while every check runs again. A live run calls Gemini now and can take a few minutes when it is busy.
        </p>
        <ul className="panel mt-5 divide-y divide-line">
          {samples === null && !error && [0, 1, 2].map((i) => <li key={i} className="pulse m-5 h-14 rounded bg-desk" />)}
          {samples?.map((s) => (
            <li key={s.id} className="grid items-center gap-x-8 gap-y-3 p-5 md:grid-cols-[1fr_auto] lg:grid-cols-[15rem_1fr_auto]">
              <SampleVerdict verdict={s.verdict} />
              <div>
                <h3 className="text-lg font-semibold">{s.title}</h3>
                <p className="max-w-[68ch] text-soft">{s.story}</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button type="button" className="btn btn-quiet" disabled={!s.recorded || starting !== null} onClick={() => start(s.id, 'recorded')}>
                  {starting === `${s.id}:recorded` ? 'Opening…' : 'Recorded run'}
                </button>
                <button type="button" className="btn btn-quiet" disabled={!health?.live_available || starting !== null} onClick={() => start(s.id, 'live')}
                  title={health?.live_available ? undefined : 'This server has no Gemini key'}>
                  {starting === `${s.id}:live` ? 'Starting…' : 'Live run'}
                </button>
              </div>
            </li>
          ))}
        </ul>
      </section>
      <RecentList />
    </>
  )
}

function SampleVerdict({ verdict }: { verdict: VerdictCode }) {
  const { icon: Icon, tone } = VERDICT_LOOK[verdict]
  return <p className={`flex items-center gap-2.5 text-xl font-bold md:col-span-2 lg:col-span-1 ${tone}`}><Icon size={24} className="shrink-0" aria-hidden />{VERDICT_LABEL[verdict]}</p>
}

/** A real page excerpt. The browser draws the marks, one after the other, from positions the citation check computed. */
function Excerpt({ of, alt, after }: { of: keyof typeof illustration; alt: string; after: number }) {
  const { src, width, height, boxes } = illustration[of]
  return (
    <div className="relative">
      <img src={src} width={width} height={height} alt={alt} className="w-full" />
      {boxes.map((b, i) => (
        <span key={i} aria-hidden className="stroke stroke-slow absolute rounded-[2px] bg-mark mix-blend-multiply"
          style={{ left: `${b.x * 100}%`, top: `${b.y * 100}%`, width: `${b.w * 100}%`, height: `${b.h * 100}%`, animationDelay: `${after + i * 120}ms` }} />
      ))}
    </div>
  )
}

function Illustration() {
  return (
    <figure className="panel overflow-hidden shadow-[0_18px_40px_-22px_rgb(17_26_44/0.35)]">
      <div className="px-5 pb-1 pt-4 font-semibold sm:px-7">The tender asks for</div>
      <div className="overflow-hidden px-2 max-sm:[mask-image:linear-gradient(90deg,transparent,black_1.5rem)] sm:px-4 [&>div]:max-sm:-ml-[84%] [&>div]:max-sm:w-[184%]">
        <Excerpt of="clause" after={225} alt="Clause 3.2 of a sample tender, with ‘minimum average annual turnover of Rs. 50,00,000’ highlighted" />
      </div>
      <div className="mt-2 border-t border-line px-5 pb-1 pt-4 font-semibold sm:px-7">The business can show</div>
      <div className="mx-auto pb-1 max-sm:px-2 sm:w-[88%]">
        <Excerpt of="evidence" after={585} alt="Sample turnover certificate with yearly figures of Rs. 36,80,000, Rs. 41,20,000 and Rs. 35,20,000 highlighted" />
      </div>
      <figcaption className="stroke stroke-slow mt-3 bg-bad px-5 py-4 text-white sm:px-7" style={{ animationDelay: '1050ms' }}>
        <span className="text-xl font-bold">Not met: ₹12,26,667 short</span>
        <span className="block text-white/90">The average is ₹37,73,333. Fictional sample data.</span>
      </figcaption>
    </figure>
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
    <section className="mx-auto max-w-7xl px-4 pb-16 sm:px-6" aria-labelledby="recent">
      <h2 id="recent" className="text-2xl font-bold">Recent checks in this browser</h2>
      {error && <p role="alert" className="mt-2 text-bad">{error}</p>}
      <ul className="panel mt-4 divide-y divide-line">
        {items.map((r) => (
          <li key={r.id} className="flex items-center gap-3 px-5 py-3">
            <a href={`#/a/${r.id}`} className="min-w-0 flex-1 hover:text-stamp hover:underline">
              <span className="block truncate font-semibold">{r.label}</span>
              <span className="block truncate text-[0.95rem] text-soft">{[r.vendor, formatDay(r.at)].filter(Boolean).join(', ')}</span>
            </a>
            <span className={`shrink-0 font-semibold ${r.verdict === 'BID' ? 'text-ok' : r.verdict === 'DONT_BID' ? 'text-bad' : 'text-ask'}`}>
              {r.verdict ? VERDICT_LABEL[r.verdict] : 'No result'}
            </span>
            <button type="button" onClick={() => remove(r.id)} className="grid size-11 place-items-center rounded-control text-soft hover:bg-bad-tint hover:text-bad" aria-label={`Delete ${r.label}`}>
              <Trash2 size={18} aria-hidden />
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}

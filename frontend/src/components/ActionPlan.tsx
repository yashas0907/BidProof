import { CircleX, ClipboardCheck, FilePlus2, MessageCircleQuestionMark, Scale } from 'lucide-react'
import { daysBetween, formatDay, plural } from '../lib'
import type { ActionItem, Analysis } from '../types'
import { CopyButton } from './Proof'

const LOOK = {
  blocker: { icon: CircleX, tone: 'text-bad', label: 'Blocker' },
  obtain: { icon: FilePlus2, tone: 'text-gap', label: 'Get this document' },
  clarify: { icon: MessageCircleQuestionMark, tone: 'text-ask', label: 'Ask the authority' },
  review: { icon: Scale, tone: 'text-ask', label: 'Check by hand' },
  prepare: { icon: ClipboardCheck, tone: 'text-soft', label: 'Prepare' },
} satisfies Record<ActionItem['kind'], unknown>

/** The steps under the date they are due, nearest date first. Inside a date they keep their order of importance. */
export function byDate(items: ActionItem[]): { due: string | null; label: string; items: ActionItem[] }[] {
  const groups = new Map<string, ActionItem[]>()
  for (const x of items) groups.set(x.due ?? '', [...(groups.get(x.due ?? '') ?? []), x])
  return [...groups].sort(([p], [q]) => (p || '9').localeCompare(q || '9')).map(([due, list]) => ({ due: due || null, label: list[0].due_label, items: list }))
}

/** The day without the year, for places where the year is clear. */
const short = (iso: string) => formatDay(iso).replace(/ \d{4}$/, '')

export function ActionPlan({ a, onOpen }: { a: Analysis; onOpen: (id: string) => void }) {
  const groups = byDate(a.actions)
  return (
    <div className="wrap grid items-start gap-x-16 gap-y-12 pb-16 pt-9 lg:grid-cols-[minmax(0,1fr)_20rem] xl:grid-cols-[minmax(0,1fr)_25rem] short:pt-6">
      <section aria-labelledby="steps">
        <h1 id="steps" className="display text-[clamp(2.3rem,4.2vw,3.7rem)]">{a.actions.length ? `${plural(a.actions.length, 'step')}, by date` : a.readiness?.verdict === 'BID' ? 'Nothing is left to do' : 'No step was found'}</h1>
        <Runway a={a} />
        <ol className="mt-9 space-y-9">
          {groups.map((g) => (
            <li key={g.due ?? 'open'} className="grid gap-x-8 gap-y-3 md:grid-cols-[9.5rem_minmax(0,1fr)]">
              <div className="md:pt-2">
                <h2 className="display text-[2.1rem]">{g.due ? short(g.due) : 'Any time'}</h2>
                {g.due && <p className="mt-1 leading-snug text-soft"><span className="block font-[660] text-ink">{plural(Math.max(0, daysBetween(a.as_of, g.due)), 'day')} left</span><span className="inline-block first-letter:uppercase">{g.label}</span></p>}
              </div>
              <ul className="sheet divide-y divide-line shadow-slip">
                {g.items.map((x) => {
                  const { icon: Icon, tone, label } = LOOK[x.kind]
                  return (
                    <li key={x.id} className="grid grid-cols-[1.75rem_minmax(0,1fr)] gap-x-2.5 p-4 sm:p-5">
                      <Icon size={23} className={`mt-0.5 ${tone}`} aria-hidden />
                      <div>
                        <h3 className="text-[1.2rem] font-[680] leading-snug">{x.title}</h3>
                        <p className={`font-[660] ${tone}`}>{label}</p>
                        <p className="mt-1 max-w-[68ch]">{x.detail}</p>
                        {x.requirement_id && <button type="button" onClick={() => onOpen(x.requirement_id!)} className="link -mb-2 mt-0.5 min-h-11">{a.findings.find((f) => f.requirement_id === x.requirement_id)?.evidence_ids.length ? 'See the proof' : 'See the clause'}</button>}
                      </div>
                    </li>
                  )
                })}
              </ul>
            </li>
          ))}
        </ol>
      </section>
      <section className="lg:sticky lg:top-20" aria-labelledby="letter">
        <h2 id="letter" className="heading text-[1.8rem] lg:mt-3">Letter to the authority</h2>
        {a.clarification_letter ? (
          <>
            <p className="mt-1.5 text-soft">A draft. Read it, change it, and send it yourself. BidProof sends nothing.</p>
            <CopyButton text={a.clarification_letter} label="Copy the letter" />
            <div className="sheet doc mt-4 whitespace-pre-wrap p-6 text-[1.05rem] leading-[1.55] shadow-slip [overflow-wrap:anywhere]">{a.clarification_letter}</div>
          </>
        ) : <p className="mt-1.5 text-soft">No clause needs a question to the authority.</p>}
      </section>
    </div>
  )
}

/** The days between today and the closing date, to scale, with the last day for questions on the way. */
function Runway({ a }: { a: Analysis }) {
  const close = a.key_dates.find((k) => k.kind === 'bid_submission')?.day
  const ask = a.key_dates.find((k) => k.kind === 'query_deadline')?.day
  const total = close ? daysBetween(a.as_of, close) : 0
  if (!close || total <= 0) return null
  const until = ask ? daysBetween(a.as_of, ask) : -1
  const share = until > 0 && until < total ? (until / total) * 100 : null
  return (
    <figure className="mt-6" role="img" aria-label={`${plural(total, 'day')} until bids close on ${formatDay(close)}.${share !== null ? ` Questions are possible until ${formatDay(ask!)}, for ${plural(until, 'day')}.` : ''}`}>
      <div aria-hidden className="relative h-12 text-white lg:h-[3.4rem]">
        <div className="absolute inset-0 flex [clip-path:polygon(0.35rem_0,100%_0,100%_100%,0_100%)]">
          {share !== null && <div className="bg-ask" style={{ width: `${share}%` }} />}
          <div className="flex-1 bg-ink" />
        </div>
        <div className="absolute inset-0 flex items-center text-[1.12rem] leading-tight">
          {share !== null && <span className="@container overflow-hidden whitespace-nowrap" style={{ width: `${share}%` }}>{share > 18 && <span className="pl-4"><strong>{plural(until, 'day')}</strong><span className="hidden @[13.5rem]:inline"> to ask questions</span></span>}</span>}
          <span className="@container flex-1 whitespace-nowrap text-right"><span className="pr-4">{share === null ? <><strong>{plural(total, 'day')}</strong> until bids close</> : <><strong>{total - until} more</strong><span className="hidden @[15rem]:inline"> to finish the papers</span></>}</span></span>
        </div>
      </div>
      <div aria-hidden className="relative mt-1.5 flex justify-between text-soft">
        <span>Today</span>
        {share !== null && share > 18 && share < 78 && <span className="absolute -translate-x-1/2 whitespace-nowrap font-[660] text-ask" style={{ left: `${share}%` }}>{short(ask!)}</span>}
        <span className="font-[660] text-ink">Bids close {short(close)}</span>
      </div>
    </figure>
  )
}

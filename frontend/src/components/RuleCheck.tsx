import type { ReactNode } from 'react'
import { STATUS_LABEL } from '../lib'
import type { Measure, Status } from '../types'
import { LINE, LOOK, reach, StatusIcon } from './Status'
import { bend, type Spot, type Tie } from './Ties'

/**
 * The stroke of one clause, drawn large and to scale. It is yellow as far as the documents prove the requirement, and hatched
 * where proof is missing. Its right end is the requirement itself, and it touches the result there.
 */
export function Reach({ status, m, note }: { status: Status; m?: Measure | null; note?: ReactNode }) {
  const short = m && m.have < m.need
  const proven = status === 'supported' ? 1 : (short && reach(m)) || 0
  const limit = m && !short ? Math.max(0.3, m.need / Math.max(m.have, 1)) : 1 // far more than enough would push the limit out of sight
  const percent = (n: number) => `${n * 100}%`
  // The proven figure is written into the yellow part where that part is long enough for it.
  const fits = (width: number) => !!m && proven * width > m.have_text.length * 9.4 + 24
  const [inside, outside] = fits(320) ? ['', 'hidden'] : fits(580) ? ['max-sm:hidden', 'sm:hidden'] : ['hidden', '']
  return (
    <figure>
      <div role={m ? 'img' : 'presentation'} aria-label={m ? `${m.have_text}. ${m.need_text}. ${m.gap_text}.` : undefined}>
        <div aria-hidden className="relative h-12 lg:h-[3.4rem] short:h-12">
          <div className="absolute inset-0 [clip-path:polygon(0.35rem_0,100%_0,100%_100%,0_100%)]">
            {proven < 1 && <div className={`unroll hatch absolute inset-y-0 right-0 border-y-2 border-current bg-white/10 ${LOOK[status].lit}`} style={{ left: percent(proven), animationDelay: '560ms' }} />}
            {proven > 0 && <div className="unroll ink-mark absolute inset-y-0 left-0" style={{ width: percent(proven), animationDelay: '260ms' }} />}
          </div>
          {m && <span className={`absolute top-1/2 -translate-y-1/2 pr-3.5 text-[1.25rem] font-[680] text-ink ${inside}`} style={{ right: percent(1 - proven) }}>{m.have_text}</span>}
          {/* The ends of the lines. They stand still while the stroke is drawn. */}
          {proven > 0 && <span data-tie="reach" className="absolute inset-y-0 left-0" style={{ width: percent(proven) }} />}
          {proven < 1 && <span data-tie="lack" className="absolute inset-y-0 right-0" style={{ left: percent(proven) }} />}
          {limit < 1 && <span data-tie="limit" className="absolute inset-y-0 w-1 -translate-x-1/2 bg-ink" style={{ left: percent(limit) }} />}
        </div>
        {m && limit < 1 && <span aria-hidden className="relative mt-2 inline-block text-[1.12rem] font-[680] leading-tight" style={{ left: percent(limit), transform: `translateX(-${limit * 100}%)` }}>{m.need_text}</span>}
      </div>
      <div className="mt-2.5 items-start justify-between gap-6 sm:flex lg:pr-4">
        {m && (
          <div aria-hidden className="flex justify-between gap-4 leading-tight sm:order-2 sm:shrink-0">
            <span className={`text-[1.12rem] sm:hidden ${outside}`}>{m.have_text}</span>
            <div className="ml-auto shrink-0 text-right">
              <p className={`display text-[2.1rem] ${LOOK[status].lit}`}>{m.gap_text}</p>
              {limit === 1 && <p className="mt-1 text-[1.12rem] font-[680]">{m.need_text}</p>}
            </div>
          </div>
        )}
        <div className="min-w-0 max-w-[62ch] leading-snug text-desk-soft max-sm:mt-2.5">
          {m && <span aria-hidden className={`text-[1.12rem] text-white max-sm:hidden ${outside === 'sm:hidden' ? 'hidden' : outside || 'block'}`}>{m.have_text}</span>}
          {note}
        </div>
      </div>
    </figure>
  )
}

/** Where the stroke ends: the result, on the colour that only results may use. */
export function Result({ status, children, className = '' }: { status: Status; children: ReactNode; className?: string }) {
  return (
    <section className={`rounded-sheet p-4 text-white shadow-sheet sm:p-5 lg:rounded-tl-none ${LOOK[status].solid} ${className}`} aria-label="Result">
      <p className="display flex items-center gap-2 text-[2.35rem]"><StatusIcon status={status} size={32} plain />{STATUS_LABEL[status]}</p>
      <div className="mt-2">{children}</div>
    </section>
  )
}

/** What Gemini said about the clause. If the rule disagreed, the words are struck out in the colour of the result, and stay readable. */
export function Claim({ says, overruled, status, className = '' }: { says: string; overruled: boolean; status: Status; className?: string }) {
  return (
    <section aria-label="Gemini’s reading">
      <h2 className="text-desk-soft">Gemini’s reading{overruled && <>, <strong className={`font-[680] ${LOOK[status].lit}`}>overruled by the rule</strong></>}</h2>
      <p className={`leading-snug ${className}`}>
        <span data-tie="claim" className="inline-block h-[1em] w-px align-middle" />
        {overruled ? <del className="struck" style={{ '--strike': LINE[status], animationDelay: '980ms' } as React.CSSProperties}>{says}</del> : says}
        <span data-tie="claim-end" className="inline-block h-[1em] w-px align-middle" />
      </p>
    </section>
  )
}

type At = (name: string) => Spot | null
/** The point where the proof ends: the edge between yellow and hatched, or the requirement when there is more than enough. */
export const landing = (at: At, straight: number) => {
  const [limit, yellow, lack] = [at('limit'), at('reach'), at('lack')]
  const x = limit ? limit.x : yellow && lack ? yellow.right : straight
  const top = (yellow ?? lack)?.top
  return top === undefined ? null : { x, top }
}

/** The missing part strikes out the claim: a line runs from the hatched part up to Gemini's words and through them. */
export const strikeOut = (status: Status): Tie => ({ id: 'overrule', color: LINE[status], width: 4, delay: 640, path: (at) => {
  const [lack, claim] = [at('lack'), at('claim')]
  if (!lack || !claim) return null
  const lane = claim.left - 20
  const x = Math.min(Math.max(lane, lack.left + 14), lack.right - 14)
  return bend([[x, lack.top + 1], [x, lack.top - 28], [lane, lack.top - 28], [lane, claim.y + 1], [claim.left + 1, claim.y + 1]], 14)
} })

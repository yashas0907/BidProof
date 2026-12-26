import { CircleX, ClipboardCheck, FilePlus2, MessageCircleQuestionMark, Scale } from 'lucide-react'
import { daysBetween, formatDay, plural } from '../lib'
import type { ActionItem, Analysis } from '../types'
import { CopyButton } from './Requirements'

const LOOK = {
  blocker: { icon: CircleX, tone: 'text-bad', label: 'Blocker' },
  obtain: { icon: FilePlus2, tone: 'text-gap', label: 'Get this document' },
  clarify: { icon: MessageCircleQuestionMark, tone: 'text-ask', label: 'Ask the authority' },
  review: { icon: Scale, tone: 'text-ask', label: 'Check by hand' },
  prepare: { icon: ClipboardCheck, tone: 'text-soft', label: 'Prepare' },
} satisfies Record<ActionItem['kind'], unknown>

export function ActionPlan({ a, onOpen }: { a: Analysis; onOpen: (id: string) => void }) {
  return (
    <div className="grid items-start gap-6 lg:grid-cols-[1fr_26rem]">
      <section className="panel" aria-labelledby="steps">
        <h2 id="steps" className="px-5 pb-3 pt-4 text-xl font-bold">Next steps</h2>
        {a.actions.length === 0 ? <p className="border-t border-line p-5 text-soft">Nothing is left to do.</p> : (
          <ol className="divide-y divide-line border-t border-line">
            {a.actions.map((x) => {
              const { icon: Icon, tone, label } = LOOK[x.kind]
              return (
                <li key={x.id} className="grid gap-x-4 gap-y-2 p-5 sm:grid-cols-[1.5rem_1fr_9rem]">
                  <Icon size={22} className={`mt-0.5 ${tone}`} aria-hidden />
                  <div>
                    <h3 className="text-lg font-semibold leading-snug">{x.title}</h3>
                    <p className={`text-[0.95rem] font-semibold ${tone}`}>{label}</p>
                    <p className="mt-1 max-w-[68ch] text-soft">{x.detail}</p>
                    {x.requirement_id && <button type="button" onClick={() => onOpen(x.requirement_id!)} className="mt-1.5 font-semibold text-stamp underline underline-offset-3 hover:text-stamp-deep">{a.findings.find((f) => f.requirement_id === x.requirement_id)?.evidence_ids.length ? 'See the proof' : 'See the clause'}</button>}
                  </div>
                  {x.due && (
                    <div className="sm:text-right">
                      <div className="font-semibold">By {formatDay(x.due)}</div>
                      <div className="text-[0.95rem] text-soft">{x.due_label}, {plural(Math.max(0, daysBetween(a.as_of, x.due)), 'day')} left</div>
                    </div>
                  )}
                </li>
              )
            })}
          </ol>
        )}
      </section>
      <section className="panel p-5 lg:sticky lg:top-4" aria-labelledby="letter">
        <h2 id="letter" className="text-xl font-bold">Draft letter to the authority</h2>
        {a.clarification_letter ? (
          <>
            <p className="mt-1 text-soft">Read it, change it, and send it yourself. BidProof sends nothing.</p>
            <CopyButton text={a.clarification_letter} label="Copy letter" />
            <div tabIndex={0} className="mt-4 max-h-[30rem] overflow-y-auto whitespace-pre-wrap rounded-control bg-desk p-4 text-[1rem]">{a.clarification_letter}</div>
          </>
        ) : <p className="mt-1 text-soft">No clause needs a question to the authority.</p>}
      </section>
    </div>
  )
}

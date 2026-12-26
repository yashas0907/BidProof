import { CircleAlert, CircleCheck, CircleX } from 'lucide-react'
import { byUrgency, daysBetween, formatDay, plural } from '../lib'
import type { Analysis } from '../types'
import { StatusTag } from './Status'

const DATE_LABEL: Record<string, string> = {
  published: 'Tender published', query_deadline: 'Last day for questions', bid_submission: 'Bids close', bid_opening: 'Bids opened',
}

export function Overview({ a, onOpen }: { a: Analysis; onOpen: (id: string) => void }) {
  const rows = byUrgency(a)
  const vendor = a.documents.filter((d) => d.role === 'vendor').length
  return (
    <div className="grid items-start gap-6 lg:grid-cols-[1fr_22rem]">
      <section className="panel overflow-hidden" aria-labelledby="matrix">
        <h2 id="matrix" className="px-5 pb-3 pt-4 text-xl font-bold">Compliance matrix</h2>
        <ul className="divide-y divide-line border-t border-line">
          {rows.map(({ requirement: r, finding: f }) => (
            <li key={r.id}>
              <button type="button" onClick={() => onOpen(r.id)}
                className="grid w-full gap-x-5 gap-y-1.5 px-5 py-4 text-left transition-colors hover:bg-stamp-tint/60 focus-visible:-outline-offset-2 md:grid-cols-[13rem_1fr_10.5rem]">
                <span><span className="block font-semibold leading-snug">{r.title}</span><span className="text-[0.95rem] text-soft">Clause {r.clause || r.id}{r.mandatory ? '' : ', desirable'}</span></span>
                <span className="text-soft">{f.explanation}</span>
                <span className="md:text-right"><StatusTag status={f.status} /></span>
              </button>
            </li>
          ))}
        </ul>
      </section>
      <div className="space-y-6">
        <section className="panel p-5" aria-labelledby="tender">
          <h2 id="tender" className="text-xl font-bold">Tender</h2>
          <p className="mt-2 font-semibold">{a.tender_title || a.label}</p>
          <p className="text-soft [overflow-wrap:anywhere]">{[a.authority, a.tender_number].filter(Boolean).join(', ')}</p>
          {a.estimated_value && <p className="mt-2">Estimated value <strong>{a.estimated_value.replace(/\s*\(.*$/s, '')}</strong></p>}
          <dl className="mt-4 space-y-2 border-t border-line pt-4">
            {a.key_dates.filter((k) => DATE_LABEL[k.kind]).map((k) => {
              const left = daysBetween(a.as_of, k.day)
              return (
                <div key={k.kind + k.day} className="flex justify-between gap-4">
                  <dt className="text-soft">{DATE_LABEL[k.kind]}</dt>
                  <dd className="text-right font-semibold">{formatDay(k.day)}
                    {(k.kind === 'bid_submission' || k.kind === 'query_deadline') && <span className={`block text-[0.95rem] font-normal ${left < 0 ? 'text-bad' : 'text-soft'}`}>{left < 0 ? 'Passed' : left === 0 ? 'Today' : `${plural(left, 'day')} left`}</span>}
                  </dd>
                </div>
              )
            })}
          </dl>
          {a.documents.filter((d) => d.role === 'tender').length === 1 && <p className="mt-4 text-soft">Only one tender file was checked. Look for corrigenda before you decide.</p>}
        </section>
        <section className="panel p-5" aria-labelledby="checks">
          <h2 id="checks" className="text-xl font-bold">Cross-checks</h2>
          <ul className="mt-3 space-y-3">
            <Check ok={!a.coverage.unmapped.length ? 'pass' : 'warn'} title="No bidder duty was skipped"
              detail={a.coverage.unmapped.length ? `${plural(a.coverage.unmapped.length, 'sentence')} could not be linked to a clause above.` : `All ${a.coverage.total} sentences that put a duty on bidders are covered.`} />
            {a.integrity.map((c) => <Check key={c.id} ok={c.outcome} title={c.title} detail={c.detail} />)}
          </ul>
          <p className="mt-4 border-t border-line pt-3 text-soft">{a.vendor_name || 'Your business'}, {plural(vendor, 'document')}</p>
        </section>
      </div>
    </div>
  )
}

function Check({ ok, title, detail }: { ok: 'pass' | 'warn' | 'fail'; title: string; detail: string }) {
  const Icon = ok === 'pass' ? CircleCheck : ok === 'warn' ? CircleAlert : CircleX
  return (
    <li className="flex gap-2.5">
      <Icon size={20} className={`mt-0.5 shrink-0 ${ok === 'pass' ? 'text-ok' : ok === 'warn' ? 'text-gap' : 'text-bad'}`} aria-hidden />
      <span><span className="font-semibold">{title}</span><span className="block text-[0.95rem] text-soft [overflow-wrap:anywhere]">{detail}</span></span>
    </li>
  )
}

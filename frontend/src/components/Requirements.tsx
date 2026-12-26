import { ArrowLeft, ArrowRight, Copy, Gavel, Search } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { BASIS_LABEL, byUrgency, formatDay, STATUS_LABEL, useWide } from '../lib'
import type { ActionItem, Ambiguity, Analysis, Citation, Finding, Requirement } from '../types'
import { PageProof, preload } from './PageProof'
import { LOOK, StatusIcon, StatusTag } from './Status'

type Row = ReturnType<typeof byUrgency>[number]
const clauseOf = (r: Requirement) => `Clause ${r.clause || r.id}`
const evidenceOf = (a: Analysis, f: Finding) => f.evidence_ids.map((id) => a.evidence.find((e) => e.id === id)).filter((e) => e !== undefined)
const tenderQuotes = (r: Requirement): Citation[] => [r.citation, ...(r.exemption ? [r.exemption] : [])].filter((c) => c.verified)

export function Requirements({ a, selected, onSelect, onPlan }: { a: Analysis; selected?: string; onSelect: (id: string) => void; onPlan: () => void }) {
  const wide = useWide()
  const rows = useMemo(() => byUrgency(a), [a])
  const index = Math.max(0, rows.findIndex((r) => r.requirement.id === selected || r.requirement.clause === selected))
  const current = rows[index]
  const [before, after] = [rows[index - 1]?.requirement, rows[index + 1]?.requirement]
  useEffect(() => {
    const next = rows[index + 1]
    if (next) preload(a, [...tenderQuotes(next.requirement), ...evidenceOf(a, next.finding).map((e) => e.citation)])
  }, [a, rows, index])
  const chosen = selected && current?.requirement.id
  useEffect(() => { // on a phone the open clause closes as the next one opens, so the list moves under the reader
    if (wide || !chosen) return
    const frame = requestAnimationFrame(() => document.getElementById(`clause-${chosen}`)?.scrollIntoView({ block: 'start' }))
    return () => cancelAnimationFrame(frame)
  }, [wide, chosen])
  if (!current) return <p className="panel p-6">No requirement was found in this tender. Check that the right file was uploaded.</p>

  function onKey(e: React.KeyboardEvent) {
    const next = e.key === 'ArrowDown' ? after : e.key === 'ArrowUp' ? before : undefined
    if (!wide || !next) return
    e.preventDefault()
    onSelect(next.id)
    document.getElementById(`clause-${next.id}`)?.focus()
  }

  const open = rows.filter((x) => x.requirement.mandatory && x.finding.status !== 'supported')
  const groups: [string, Row[]][] = [
    [open.length === 1 ? 'needs action' : 'need action', open],
    ['proven', rows.filter((x) => x.requirement.mandatory && x.finding.status === 'supported')],
    ['desirable, not mandatory', rows.filter((x) => !x.requirement.mandatory)],
  ]
  const detail = <Detail key={current.requirement.id} a={a} r={current.requirement} f={current.finding} onPlan={onPlan} titled={wide} />
  return (
    <div className="grid items-start gap-6 lg:grid-cols-[20rem_1fr]">
      <div onKeyDown={onKey} className="panel overflow-hidden lg:sticky lg:top-4">
        {groups.filter(([, list]) => list.length).map(([label, list]) => (
          <section key={label} className="border-line [&:not(:first-child)]:border-t" aria-label={`${list.length} ${label}`}>
            <h3 className="bg-desk/70 px-4 py-1.5 text-[0.95rem] font-semibold text-soft">{list.length} {label}</h3>
            <ul className="divide-y divide-line border-t border-line">
              {list.map(({ requirement: r, finding: f }) => {
                const active = r.id === current.requirement.id
                return (
                  <li key={r.id}>
                    <button type="button" id={`clause-${r.id}`} onClick={() => onSelect(r.id)} aria-pressed={active}
                      className={`flex w-full items-start gap-3 px-4 py-2.5 text-left transition-colors focus-visible:-outline-offset-2 ${active ? 'bg-stamp-tint' : 'hover:bg-desk'}`}>
                      <span className="mt-0.5"><StatusIcon status={f.status} /></span>
                      <span className="min-w-0 flex-1">
                        <span className="block font-semibold leading-snug">{r.title}</span>
                        <span className="flex justify-between gap-3 text-[0.95rem] text-soft"><span>{clauseOf(r)}</span><span className={`font-semibold ${LOOK[f.status].text}`}>{STATUS_LABEL[f.status]}</span></span>
                      </span>
                    </button>
                    {!wide && active && <div className="border-t border-line">{detail}</div>}
                  </li>
                )
              })}
            </ul>
          </section>
        ))}
      </div>
      {wide && (
        <div className="panel overflow-hidden">
          {detail}
          <nav className="flex justify-between gap-4 border-t border-line px-6 py-4" aria-label="Other clauses">
            {before ? <button type="button" onClick={() => onSelect(before.id)} className="btn btn-quiet min-w-0"><ArrowLeft size={17} className="shrink-0" aria-hidden /><span className="truncate">{before.title}</span></button> : <span />}
            {after && <button type="button" onClick={() => onSelect(after.id)} className="btn btn-quiet min-w-0"><span className="truncate">{after.title}</span><ArrowRight size={17} className="shrink-0" aria-hidden /></button>}
          </nav>
        </div>
      )}
    </div>
  )
}

const AMENDED = 'Wording from the corrigendum, which replaced the original'

/** One sheet that reads from top to bottom: what the tender asks for, what the documents show, and what the check concluded. */
function Detail({ a, r, f, onPlan, titled }: { a: Analysis; r: Requirement; f: Finding; onPlan: () => void; titled: boolean }) {
  const evidence = evidenceOf(a, f)
  const asks = tenderQuotes(r)
  const step = a.actions.find((x) => x.requirement_id === r.id)
  const shows = a.synthetic ? 'The business can show' : 'You can show'
  return (
    <article>
      {titled ? (
        <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 px-4 pb-4 pt-4 sm:px-6">
          <div className="min-w-0">
            <h2 className="text-2xl font-bold">{r.title}</h2>
            <p className="text-soft">{clauseOf(r)}, {r.mandatory ? 'mandatory' : 'desirable'}{r.amends && `. ${AMENDED}`}</p>
          </div>
          <StatusTag status={f.status} />
        </div>
      ) : ( // the pressed row right above already names the clause and its status
        <>
          <h2 className="sr-only">{r.title}</h2>
          {r.amends && <p className="px-4 py-3 text-soft">{AMENDED}</p>}
        </>
      )}
      {asks.length > 0 && <PageProof a={a} citations={asks} title="The tender asks for" />}
      {evidence.length > 0 ? <PageProof a={a} citations={evidence.map((e) => e.citation)} title={shows} least={0.16} /> : (
        <section className="border-t border-line px-4 pb-5 pt-4 sm:px-6" aria-label={shows}>
          <h3 className="text-lg font-semibold">{shows}</h3>
          <div className="mt-3 rounded-control border-2 border-dashed border-[#9dabbd] p-4">
            <p className="font-semibold">Nothing in the upload proves this clause.</p>
            {f.searched_for.length > 0 && (
              <p className="mt-1.5 flex gap-2 text-soft"><Search size={18} className="mt-0.5 shrink-0" aria-hidden />The agent searched every page for {f.searched_for.map((q) => `“${q}”`).join(', ')}.</p>
            )}
          </div>
        </section>
      )}
      <Conclusion a={a} r={r} f={f} />
      <div className="space-y-3 px-4 py-4 sm:px-6">
        {step && <NextStep step={step} onPlan={onPlan} />}
        <p className="max-w-[80ch] text-soft">
          {BASIS_LABEL[f.basis]}. {asks.length + evidence.length > 0 && 'Every marked quotation was found word for word on its page.'}
          {!f.overruled && f.ai_rationale && <> The agent’s note: “{f.ai_rationale}”</>}
          {evidence.some((e) => e.found_by === 'rule') && ' Some figures were read by a rule because the model skipped them.'}
        </p>
      </div>
    </article>
  )
}

function Conclusion({ a, r, f }: { a: Analysis; r: Requirement; f: Finding }) {
  const unclear = a.ambiguities.find((x) => x.requirement_id === r.id)
  return (
    <section className={`${LOOK[f.status].solid} px-4 py-4 text-white sm:px-6`} aria-label="What the check concluded">
      <div className="flex gap-3">
        <span className="mt-0.5"><StatusIcon status={f.status} size={26} plain /></span>
        <div className="min-w-0 max-w-[75ch]">
          <p className="text-lg"><strong className="text-xl">{STATUS_LABEL[f.status]}.</strong> {f.explanation || 'This clause was not assessed.'}</p>
          {f.computation && <p className="mt-1 text-lg font-semibold [overflow-wrap:anywhere]">{f.computation}</p>}
          {f.overruled && (
            <p className="mt-3 flex gap-2.5 border-t border-white/35 pt-3">
              <Gavel size={20} className="mt-0.5 shrink-0" aria-hidden />
              <span><strong>The rules overruled the agent.</strong> It had said: <del className="decoration-2">“{f.ai_rationale}”</del></span>
            </p>
          )}
          {unclear && <Unclear x={unclear} r={r} />}
        </div>
      </div>
    </section>
  )
}

function NextStep({ step, onPlan }: { step: ActionItem; onPlan: () => void }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 border-b border-line pb-4">
      <p><strong className="block">What to do</strong> {step.title}{step.due && <>, by <strong>{formatDay(step.due)}</strong></>}</p>
      <button type="button" onClick={onPlan} className="btn btn-quiet">Open the action plan<ArrowRight size={17} aria-hidden /></button>
    </div>
  )
}

function Unclear({ x, r }: { x: Ambiguity; r: Requirement }) {
  if (x.resolved) return <p className="mt-2 text-white/90">The unclear words in this clause are defined elsewhere in the tender: “{x.definition?.quote}”</p>
  return (
    <div className="mt-3 space-y-2 border-t border-white/35 pt-3">
      <p><strong>Unclear words:</strong> {x.phrases.map((p) => `“${p}”`).join(', ')}</p>
      <p><strong>Ask the authority:</strong> {x.question}</p>
      <CopyButton text={`${clauseOf(r)}: ${x.question}`} label="Copy the question" />
    </div>
  )
}

export function CopyButton({ text, label }: { text: string; label: string }) {
  const [state, setState] = useState<'idle' | 'done' | 'failed'>('idle')
  async function copy() {
    try { await navigator.clipboard.writeText(text); setState('done') } catch { setState('failed') }
    setTimeout(() => setState('idle'), 2500)
  }
  return (
    <button type="button" onClick={copy} className="btn btn-quiet mt-1 px-3.5" aria-live="polite">
      <Copy size={16} aria-hidden />{state === 'done' ? 'Copied' : state === 'failed' ? 'Select the text to copy it' : label}
    </button>
  )
}

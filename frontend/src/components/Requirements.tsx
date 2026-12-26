import { ArrowLeft, ArrowRight, Copy, Gavel, Search } from 'lucide-react'
import { useMemo, useState } from 'react'
import { BASIS_LABEL, byUrgency, useWide } from '../lib'
import type { Ambiguity, Analysis, Citation, Finding, Requirement } from '../types'
import { PageProof } from './PageProof'
import { StatusIcon, StatusTag } from './Status'

export function Requirements({ a, selected, onSelect }: { a: Analysis; selected?: string; onSelect: (id: string) => void }) {
  const wide = useWide()
  const rows = useMemo(() => byUrgency(a), [a])
  const index = Math.max(0, rows.findIndex((r) => r.requirement.id === selected || r.requirement.clause === selected))
  const current = rows[index]
  if (!current) return <p className="panel p-6">No requirement was found in this tender. Check that the right file was uploaded.</p>
  const [before, after] = [rows[index - 1]?.requirement, rows[index + 1]?.requirement]

  function onKey(e: React.KeyboardEvent<HTMLUListElement>) {
    const next = e.key === 'ArrowDown' ? after : e.key === 'ArrowUp' ? before : undefined
    if (!wide || !next) return
    e.preventDefault()
    onSelect(next.id)
    document.getElementById(`clause-${next.id}`)?.focus()
  }

  const detail = <Detail key={current.requirement.id} a={a} r={current.requirement} f={current.finding} />
  return (
    <div className="grid items-start gap-6 lg:grid-cols-[21rem_1fr]">
      <ul onKeyDown={onKey} aria-label="Clauses" className="panel divide-y divide-line overflow-hidden lg:sticky lg:top-4">
        {rows.map(({ requirement: r, finding: f }) => {
          const active = r.id === current.requirement.id
          return (
            <li key={r.id}>
              <button type="button" id={`clause-${r.id}`} onClick={() => onSelect(r.id)} aria-pressed={active}
                className={`flex w-full items-start gap-3 px-4 py-3 text-left transition-colors focus-visible:-outline-offset-2 ${active ? 'bg-stamp-tint' : 'hover:bg-desk'}`}>
                <span className="mt-0.5"><StatusIcon status={f.status} /></span>
                <span className="min-w-0">
                  <span className="block font-semibold leading-snug">{r.title}</span>
                  <span className="block text-[0.95rem] text-soft">Clause {r.clause || r.id}{r.mandatory ? '' : ', desirable'}</span>
                </span>
                <span className="sr-only">Status: {f.status.replace('_', ' ')}</span>
              </button>
              {!wide && active && <div className="border-t border-line p-4">{detail}</div>}
            </li>
          )
        })}
      </ul>
      {wide && (
        <div className="panel p-6">
          {detail}
          <nav className="mt-5 flex justify-between gap-4 border-t border-line pt-4" aria-label="Other clauses">
            {before ? <button type="button" onClick={() => onSelect(before.id)} className="btn btn-quiet min-w-0"><ArrowLeft size={17} className="shrink-0" aria-hidden /><span className="truncate">{before.title}</span></button> : <span />}
            {after && <button type="button" onClick={() => onSelect(after.id)} className="btn btn-quiet min-w-0"><span className="truncate">{after.title}</span><ArrowRight size={17} className="shrink-0" aria-hidden /></button>}
          </nav>
        </div>
      )}
    </div>
  )
}

function Detail({ a, r, f }: { a: Analysis; r: Requirement; f: Finding }) {
  const evidence = f.evidence_ids.map((id) => a.evidence.find((e) => e.id === id)).filter((e) => e !== undefined)
  const unclear = a.ambiguities.find((x) => x.requirement_id === r.id)
  const clause: Citation[] = [r.citation, ...(r.exemption ? [r.exemption] : [])].filter((c) => c.verified)
  return (
    <article>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <h2 className="text-2xl font-bold">{r.title}</h2>
        <StatusTag status={f.status} />
      </div>
      <p className="mt-2 max-w-[75ch] text-lg">{f.explanation || 'This clause was not assessed.'}</p>
      {f.computation && <p className="mt-3 rounded-control bg-desk px-4 py-3 text-lg font-semibold">{f.computation}</p>}
      {f.overruled && (
        <p className="mt-3 flex max-w-[75ch] gap-2.5 rounded-control bg-bad-tint px-4 py-3">
          <Gavel size={20} className="mt-0.5 shrink-0 text-bad" aria-hidden />
          <span><strong>The rules overruled the agent.</strong> It proposed this clause as met: “{f.ai_rationale}”</span>
        </p>
      )}
      {unclear && <Unclear x={unclear} r={r} />}
      <div className="mt-6 grid gap-6 xl:grid-cols-2">
        <PageProof a={a} citations={clause} title="Tender" />
        {evidence.length > 0 ? <PageProof a={a} citations={evidence.map((e) => e.citation)} title="Your evidence" /> : (
          <div>
            <div className="mb-2 font-semibold">Your evidence</div>
            <div className="rounded-control border border-dashed border-[#9dabbd] p-5">
              <p className="font-semibold">Nothing in your upload proves this clause.</p>
              {f.searched_for.length > 0 && (
                <p className="mt-2 flex gap-2 text-soft"><Search size={18} className="mt-0.5 shrink-0" aria-hidden />The agent searched every page for {f.searched_for.map((q) => `“${q}”`).join(', ')}.</p>
              )}
              <p className="mt-2 text-soft">You may still have this document. Add it and run the check again.</p>
            </div>
          </div>
        )}
      </div>
      <p className="mt-6 border-t border-line pt-4 text-soft">
        {BASIS_LABEL[f.basis]}.{!f.overruled && f.ai_rationale && <> The agent’s note: “{f.ai_rationale}”</>}
        {r.amends && ' A corrigendum replaced the original wording of this clause.'}
        {evidence.some((e) => e.found_by === 'rule') && ' Some figures were read by a rule because the model skipped them.'}
      </p>
    </article>
  )
}

function Unclear({ x, r }: { x: Ambiguity; r: Requirement }) {
  if (x.resolved) return <p className="mt-3 text-soft">The unclear words in this clause are defined elsewhere in the tender: “{x.definition?.quote}”</p>
  return (
    <div className="mt-4 rounded-control bg-ask-tint p-4">
      <p><strong>Unclear words:</strong> {x.phrases.map((p) => `“${p}”`).join(', ')}. {x.explanation}</p>
      <p className="mt-2 max-w-[75ch]"><strong>Ask the authority:</strong> {x.question}</p>
      <CopyButton text={`Clause ${r.clause}: ${x.question}`} label="Copy question" />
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
    <button type="button" onClick={copy} className="btn btn-quiet mt-3 min-h-10 px-3" aria-live="polite">
      <Copy size={16} aria-hidden />{state === 'done' ? 'Copied' : state === 'failed' ? 'Select the text to copy it' : label}
    </button>
  )
}

import { CircleCheck, CircleDashed, CircleX, FileX, Scale } from 'lucide-react'
import { STATUS_LABEL } from '../lib'
import type { Measure, Status, VerdictCode } from '../types'

/** `solid` carries white text on paper, `lit` is for the desk. Each pair has a contrast of at least 6 to 1. */
export const LOOK = {
  supported: { icon: CircleCheck, text: 'text-ok', tint: 'bg-ok-tint', solid: 'bg-ok', lit: 'text-ok-lit' },
  not_met: { icon: CircleX, text: 'text-bad', tint: 'bg-bad-tint', solid: 'bg-bad', lit: 'text-bad-lit' },
  missing_evidence: { icon: FileX, text: 'text-gap', tint: 'bg-gap-tint', solid: 'bg-gap', lit: 'text-gap-lit' },
  needs_review: { icon: Scale, text: 'text-ask', tint: 'bg-ask-tint', solid: 'bg-ask', lit: 'text-ask-lit' },
  pending: { icon: CircleDashed, text: 'text-soft', tint: 'bg-paper', solid: 'bg-soft', lit: 'text-desk-soft' },
} satisfies Record<Status, unknown>
/** The colour of a clause's line on the desk. A proven clause keeps the yellow of its mark. */
export const LINE: Record<Status, string> = {
  supported: 'var(--color-mark)', not_met: 'var(--color-bad-lit)', missing_evidence: 'var(--color-gap-lit)', needs_review: 'var(--color-ask-lit)', pending: 'var(--color-desk-line)',
}
export const VERDICT_LOOK = {
  BID: { icon: CircleCheck, text: 'text-ok', solid: 'bg-ok' }, DONT_BID: { icon: CircleX, text: 'text-bad', solid: 'bg-bad' }, NEEDS_HUMAN_REVIEW: { icon: Scale, text: 'text-ask', solid: 'bg-ask' },
} satisfies Record<VerdictCode, unknown>

export function StatusIcon({ status, size = 20, plain = false }: { status: Status; size?: number; plain?: boolean }) {
  const { icon: Icon, text } = LOOK[status]
  return <Icon size={size} strokeWidth={2.2} className={`shrink-0 ${plain ? '' : text}`} aria-hidden />
}

export function StatusTag({ status }: { status: Status }) {
  const { text, tint } = LOOK[status]
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-[4px] py-0.5 pl-1.5 pr-2 text-[0.95rem] font-[660] ${text} ${tint}`}>
      <StatusIcon status={status} size={16} />{STATUS_LABEL[status]}
    </span>
  )
}

/** How much of a requirement the documents prove, where a rule could measure it. */
export const reach = (m?: Measure | null) => (m ? Math.max(0, Math.min(1, m.have / Math.max(m.need, 1))) : undefined)

/**
 * One clause as one stroke of the highlighter: yellow as far as the proof reaches, hatched in the colour of its status where
 * it is missing. The rule check draws the same stroke large.
 */
export function Stroke({ status, share }: { status: Status; share?: number }) {
  const proven = status === 'supported' ? 1 : status === 'not_met' ? share ?? 0 : 0
  return (
    <span aria-hidden className="chisel relative block h-full overflow-hidden">
      {proven < 1 && <span className={`hatch absolute inset-y-0 right-0 ${LOOK[status].text} ${LOOK[status].tint}`} style={{ left: `${proven * 100}%` }} />}
      <span className="ink-mark absolute inset-y-0 left-0" style={{ width: `${proven * 100}%` }} />
    </span>
  )
}

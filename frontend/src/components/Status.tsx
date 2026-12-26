import { CircleCheck, CircleDashed, CircleX, FileX, Scale } from 'lucide-react'
import { STATUS_LABEL } from '../lib'
import type { Status } from '../types'

const LOOK = {
  supported: { icon: CircleCheck, text: 'text-ok', tint: 'bg-ok-tint' },
  not_met: { icon: CircleX, text: 'text-bad', tint: 'bg-bad-tint' },
  missing_evidence: { icon: FileX, text: 'text-gap', tint: 'bg-gap-tint' },
  needs_review: { icon: Scale, text: 'text-ask', tint: 'bg-ask-tint' },
  pending: { icon: CircleDashed, text: 'text-soft', tint: 'bg-desk' },
} satisfies Record<Status, unknown>

export function StatusIcon({ status, size = 20, plain = false }: { status: Status; size?: number; plain?: boolean }) {
  const { icon: Icon, text } = LOOK[status]
  return <Icon size={size} strokeWidth={2} className={`shrink-0 ${plain ? '' : text}`} aria-hidden />
}

export function StatusTag({ status }: { status: Status }) {
  const { text, tint } = LOOK[status]
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[0.95rem] font-semibold ${text} ${tint}`}>
      <StatusIcon status={status} size={16} />{STATUS_LABEL[status]}
    </span>
  )
}

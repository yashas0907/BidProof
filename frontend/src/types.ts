export type Status = 'supported' | 'not_met' | 'missing_evidence' | 'needs_review' | 'pending'
export type VerdictCode = 'BID' | 'DONT_BID' | 'NEEDS_HUMAN_REVIEW'
export type Phase = 'understand' | 'plan' | 'execute' | 'verify' | 'report'

export interface Box { x: number; y: number; w: number; h: number }
export interface Citation {
  document_id: string; page: number; quote: string; verified: boolean; failure: string | null
  corrected_from_page: number | null; expanded: boolean; boxes: Box[]
}
export interface Doc {
  id: string; role: 'tender' | 'vendor'; filename: string; doc_type: string | null; holder_name: string
  pages: { number: number; state: 'readable' | 'unreadable' | 'blank'; width: number; height: number }[]
}
export interface KeyDate { kind: string; label: string; day: string; citation: Citation }
export interface Requirement {
  id: string; title: string; clause: string; mandatory: boolean; check: string; citation: Citation; exemption: Citation | null
  amends: Citation | null; required_documents: string[]
}
export interface Evidence { id: string; document_id: string; kind: string; label: string; citation: Citation; found_by: 'model' | 'rule' }
export interface Ambiguity {
  requirement_id: string; phrases: string[]; explanation: string; question: string; resolved: boolean; definition: Citation | null
}
/** What a rule compared. Days are counted from the day the check is judged as of. */
export interface Measure { unit: 'inr' | 'days'; have: number; need: number; have_text: string; need_text: string; gap_text: string }
export interface Finding {
  requirement_id: string; status: Status; basis: 'rule' | 'rule_and_ai' | 'ai' | 'none'; explanation: string; computation: string; measure: Measure | null
  evidence_ids: string[]; ai_rationale: string; overruled: boolean; searched_for: string[]
}
export interface IntegrityCheck { id: string; title: string; outcome: 'pass' | 'warn' | 'fail'; detail: string }
export interface ActionItem {
  id: string; kind: 'blocker' | 'obtain' | 'clarify' | 'review' | 'prepare'; title: string; detail: string
  requirement_id: string | null; due: string | null; due_label: string
}
export interface Readiness {
  verdict: VerdictCode; headline: string; reasons: string[]; mandatory_total: number; mandatory_supported: number; complete: boolean
}
export interface TraceEvent {
  seq: number; at: string; phase: Phase; actor: 'agent' | 'tool' | 'verifier' | 'system'; tool: string | null; title: string
  detail: string; reason: string; outcome: 'ok' | 'rejected' | 'blocked' | 'error' | 'info'; duration_ms: number | null
  requirement_ids: string[]; status: Status | null; overruled: boolean
}
export interface Analysis {
  id: string; created_at: string; as_of: string; label: string; mode: 'live' | 'recorded'; recorded_on: string | null
  synthetic: boolean; status: 'queued' | 'running' | 'completed' | 'partial' | 'failed'; error: string | null; activity: string
  models_used: string[]; model_calls: number; documents: Doc[]; tender_title: string; tender_number: string; authority: string
  estimated_value: string; vendor_name: string; key_dates: KeyDate[]; requirements: Requirement[]; evidence: Evidence[]
  rejected_citations: Citation[]; ambiguities: Ambiguity[]; coverage: { total: number; unmapped: Citation[] }; findings: Finding[]
  integrity: IntegrityCheck[]; plan: { goal: string; tool: string }[]; trace: TraceEvent[]; readiness: Readiness | null
  actions: ActionItem[]; clarification_letter: string
}
export interface Health {
  live_available: boolean; model: string; limits: { max_file_mb: number; max_files: number; max_pages: number }; retention_hours: number
}
export interface Sample {
  id: string; title: string; vendor: string; story: string; files: number; recorded: boolean; verdict: VerdictCode
  paths: { role: 'tender' | 'vendor'; path: string }[]
}

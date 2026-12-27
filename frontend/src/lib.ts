import { useEffect, useState } from 'react'
import type { Analysis, Finding, Requirement, Status, VerdictCode } from './types'

export const STATUS_LABEL: Record<Status, string> = {
  supported: 'Supported', not_met: 'Not met', missing_evidence: 'Evidence missing', needs_review: 'Needs review', pending: 'Not checked yet',
}
export const VERDICT_LABEL: Record<VerdictCode, string> = {
  BID: 'Bid', DONT_BID: 'Don’t bid', NEEDS_HUMAN_REVIEW: 'Needs human review',
}
export const BASIS_LABEL: Record<Finding['basis'], string> = {
  rule: 'A fixed rule decided this', rule_and_ai: 'A fixed rule decided this, and Gemini judged relevance',
  ai: 'Gemini suggested this, and no fixed rule can confirm it', none: 'Not decided',
}

const DAY = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
export const formatDay = (iso: string) => DAY.format(new Date(`${iso.slice(0, 10)}T00:00:00Z`))
export const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(to.slice(0, 10)) - Date.parse(from.slice(0, 10))) / 86_400_000)
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
export const docName = (a: Analysis, id: string) => a.documents.find((d) => d.id === id)?.filename ?? id
export const isRunning = (a: Analysis) => a.status === 'queued' || a.status === 'running'

/** The clause in short: its number, or the internal ID where the tender gives none. */
export const clauseNo = (r: Requirement) => r.clause || r.id
export const evidenceOf = (a: Analysis, f: Finding) => f.evidence_ids.map((id) => a.evidence.find((e) => e.id === id)).filter((e) => e !== undefined)

const URGENCY: Status[] = ['not_met', 'missing_evidence', 'needs_review', 'pending', 'supported']
/** Problems first, mandatory before desirable, otherwise in tender order. */
export function byUrgency(a: Analysis): { requirement: Requirement; finding: Finding }[] {
  return a.requirements
    .map((requirement, i) => ({ requirement, finding: a.findings.find((f) => f.requirement_id === requirement.id)!, i }))
    .filter((x) => x.finding)
    .sort((x, y) => Number(y.requirement.mandatory) - Number(x.requirement.mandatory)
      || URGENCY.indexOf(x.finding.status) - URGENCY.indexOf(y.finding.status) || x.i - y.i)
}

const currentRoute = () => location.hash.slice(1) || '/'
const pageOf = (route: string) => route.split('/').slice(0, 3).join('/')

/** `replace` is for small moves inside a page, so that Back does not step through each of them. */
export function navigate(path: string, replace = false) {
  if (!replace) { location.hash = path; return }
  history.replaceState(null, '', `#${path}`)
  dispatchEvent(new HashChangeEvent('hashchange'))
}

export function useRoute(): string {
  const [route, setRoute] = useState(currentRoute)
  useEffect(() => {
    let page = pageOf(currentRoute())
    const update = () => {
      const next = currentRoute()
      if (pageOf(next) !== page) scrollTo(0, 0)
      page = pageOf(next)
      setRoute(next)
    }
    addEventListener('hashchange', update)
    return () => removeEventListener('hashchange', update)
  }, [])
  return route
}

export function useWide(query = '(min-width: 1024px)'): boolean {
  const [wide, setWide] = useState(() => matchMedia(query).matches)
  useEffect(() => {
    const m = matchMedia(query)
    const update = () => setWide(m.matches)
    m.addEventListener('change', update)
    return () => m.removeEventListener('change', update)
  }, [query])
  return wide
}

/** Analyses are private to whoever has their ID, so the list of recent ones lives only in this browser. */
export interface Recent { id: string; label: string; vendor: string; verdict: VerdictCode | null; at: string }
const KEY = 'bidproof.recent'
export function readRecent(): Recent[] {
  try { return JSON.parse(localStorage.getItem(KEY) ?? '[]') } catch { return [] }
}
function writeRecent(list: Recent[]) {
  try { localStorage.setItem(KEY, JSON.stringify(list.slice(0, 8))) } catch { /* private browsing: the list is optional */ }
}
export function remember(a: Analysis) {
  const item = { id: a.id, label: a.synthetic ? `Sample: ${a.label}` : a.tender_title || a.label, vendor: a.vendor_name, verdict: a.readiness?.verdict ?? null, at: a.created_at }
  writeRecent([item, ...readRecent().filter((r) => r.id !== a.id)])
}
export const forget = (id: string) => writeRecent(readRecent().filter((r) => r.id !== id))

/** True when something that normally takes a moment has kept the visitor waiting for four seconds. */
export function useLate(waiting: boolean): boolean {
  const [late, setLate] = useState(false)
  useEffect(() => {
    if (!waiting) return
    const timer = setTimeout(() => setLate(true), 4000)
    return () => { clearTimeout(timer); setLate(false) }
  }, [waiting])
  return late
}
export const LATE = 'Still waiting for the server. After a quiet spell it needs about a minute to start.'

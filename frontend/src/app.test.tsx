import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { byUrgency, daysBetween, formatDay } from './lib'
import { App } from './App'
import { areaAround, mainBoxes } from './components/PageProof'
import { NewAnalysis } from './pages/New'
import type { ActionItem, Analysis, Finding, Health, Requirement, Status } from './types'

const HEALTH: Health = { live_available: true, model: 'm', limits: { max_file_mb: 1, max_files: 5, max_pages: 9 }, retention_hours: 24 }
const cite = { document_id: 'T1', page: 1, quote: 'The bidder shall', verified: true, failure: null, corrected_from_page: null, expanded: false, boxes: [] }
const req = (id: string, mandatory = true) => ({ id, title: `Need ${id}`, clause: id, mandatory, check: 'document', citation: cite, exemption: null, amends: null, required_documents: [] }) as Requirement
const find = (id: string, status: Status, more: Partial<Finding> = {}) =>
  ({ requirement_id: id, status, basis: 'rule', explanation: `Why ${id}`, computation: '', evidence_ids: [], ai_rationale: '', overruled: false, searched_for: [], ...more }) as Finding

function analysis(over: Partial<Analysis>): Analysis {
  return {
    id: 'x', created_at: '2026-12-26T10:00:00Z', as_of: '2026-12-26', label: 'Tender', mode: 'live', recorded_on: null, synthetic: false, status: 'completed', error: null,
    models_used: ['m'], model_calls: 3, documents: [{ id: 'T1', role: 'tender', filename: 't.pdf', doc_type: null, holder_name: '', pages: [{ number: 1, state: 'readable', width: 595, height: 842 }] }],
    tender_title: '', tender_number: '', authority: '', estimated_value: '', vendor_name: '', key_dates: [], requirements: [], evidence: [], rejected_citations: [], ambiguities: [],
    coverage: { total: 0, unmapped: [] }, findings: [], integrity: [], plan: [], trace: [], readiness: null, actions: [], clarification_letter: '', ...over,
  }
}
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

beforeEach(() => {
  vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener() {}, removeEventListener() {} }))
  Element.prototype.scrollIntoView = () => {}
})
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); localStorage.clear(); history.replaceState(null, '', '#/') })
const openCheck = (path = '/a/x') => { history.replaceState(null, '', `#${path}`); render(<App />) }

test('problems come first, and desirable clauses come last', () => {
  const a = analysis({ requirements: [req('A'), req('B'), req('C', false), req('D')], findings: [find('A', 'supported'), find('B', 'needs_review'), find('C', 'not_met'), find('D', 'not_met')] })
  expect(byUrgency(a).map((x) => x.requirement.id)).toEqual(['D', 'B', 'A', 'C'])
})

test('dates do not shift with the time zone', () => {
  expect(formatDay('2027-01-22')).toMatch(/^22 Jan/)
  expect(daysBetween('2026-12-26', '2027-01-22')).toBe(27)
})

test('the start button explains what is missing and rejects a bad file', async () => {
  vi.stubGlobal('fetch', vi.fn(async (_: string, init: RequestInit) =>
    ((init.body as FormData).get('file') as File).name === 'bad.pdf' ? reply({ detail: 'This is not a PDF file.' }, 422) : reply({ pages: 2, unreadable_pages: [2] })))
  render(<NewAnalysis health={HEALTH} />)
  const start = screen.getByRole('button', { name: 'Start the check' }) as HTMLButtonElement
  const add = (label: string, name: string) => fireEvent.change(screen.getByLabelText(label), { target: { files: [new File(['%PDF'], name)] } })
  expect(start.disabled).toBe(true)
  screen.getByText('Add the tender PDF.')
  add('Tender files', 'tender.pdf')
  await screen.findByText(/No readable text on page 2/)
  add('Your documents files', 'bad.pdf')
  await screen.findByText('This is not a PDF file.')
  fireEvent.click(screen.getByLabelText('Remove bad.pdf'))
  add('Your documents files', 'gst.pdf')
  await screen.findByText('Confirm the privacy note.')
  fireEvent.click(screen.getByRole('checkbox'))
  expect(start.disabled).toBe(false)
})

test('a failed run shows the cause and no verdict, and can be run again', async () => {
  const calls: string[] = []
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    calls.push(url)
    return url.endsWith('/retry') ? reply({ id: 'x' }, 202) : reply(analysis({ status: 'failed', error: 'Gemini is overloaded.' }))
  }))
  openCheck()
  await screen.findByText(/Gemini is overloaded\. No result is shown/)
  expect(screen.queryByRole('heading', { name: /bid$|human review$/i })).toBeNull()
  expect(screen.queryByText(/mandatory clauses proven/)).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Run it again' }))
  await waitFor(() => expect(calls).toContain('/api/analyses/x/retry'))
})

test('a finished run shows the verdict, and says when rules overruled the agent', async () => {
  const a = analysis({
    status: 'partial', requirements: [req('A')], findings: [find('A', 'not_met', { overruled: true, ai_rationale: 'It looks valid.' })],
    readiness: { verdict: 'DONT_BID', headline: 'Not ready', reasons: ['Not met: A'], mandatory_total: 1, mandatory_supported: 0, complete: false },
  })
  vi.stubGlobal('fetch', vi.fn(async () => reply(a)))
  openCheck()
  await screen.findByRole('heading', { name: 'Don’t bid' })
  screen.getByText(/fixed rules settled the remaining clauses/)
  screen.getByText('The rules overruled the agent.') // the proof is open without a press
  expect(screen.getByText('“It looks valid.”').tagName).toBe('DEL')
  screen.getByText('Nothing in the upload proves this clause.')
})

test('the address opens one clause, and the arrow keys, tabs and page title follow it', async () => {
  const a = analysis({
    requirements: [req('3.1(a)'), req('B')], findings: [find('3.1(a)', 'not_met'), find('B', 'supported')], status: 'completed',
    readiness: { verdict: 'DONT_BID', headline: 'Not ready', reasons: [], mandatory_total: 2, mandatory_supported: 1, complete: true },
  })
  vi.stubGlobal('fetch', vi.fn(async () => reply(a)))
  openCheck('/a/x/proof/B')
  await screen.findByRole('heading', { name: 'Need B' })
  await waitFor(() => expect(document.title).toBe('Don’t bid | BidProof'))
  fireEvent.keyDown(document.getElementById('clause-B')!, { key: 'ArrowUp' })
  await screen.findByRole('heading', { name: 'Need 3.1(a)' })
  expect(location.hash).toBe('#/a/x/proof/3.1(a)')
  await waitFor(() => expect(document.activeElement?.id).toBe('clause-3.1(a)'))
  fireEvent.click(screen.getByRole('tab', { name: 'Compliance matrix' }))
  await screen.findByRole('heading', { name: 'Compliance matrix' })
  fireEvent.click(screen.getByRole('button', { name: 'Clause B, Need B: Supported' }))
  await screen.findByRole('heading', { name: 'Need B' })
})

test('the verdict names what stands in the way and what to do first, and never lists a proven clause as open', async () => {
  const step = (id: string, title: string, kind: ActionItem['kind']) => ({ id, title, kind, detail: '', due: '2027-01-05', due_label: 'deadline', requirement_id: id }) as unknown as ActionItem
  const a = analysis({
    requirements: [req('A'), req('B'), req('C'), req('D', false)],
    findings: [find('A', 'supported'), find('B', 'needs_review'), find('C', 'missing_evidence'), find('D', 'missing_evidence')], status: 'completed',
    actions: [step('D', 'Optional: Need D', 'prepare'), step('C', 'Obtain: Need C', 'obtain'), step('B', 'Ask about B', 'clarify')],
    readiness: { verdict: 'DONT_BID', headline: 'Not ready', reasons: ['Missing: Need C', 'The closing date has passed.'], mandatory_total: 3, mandatory_supported: 1, complete: true },
  })
  vi.stubGlobal('fetch', vi.fn(async () => reply(a)))
  openCheck()
  const verdict = within(await screen.findByRole('region', { name: 'Don’t bid' }))
  verdict.getByText('The closing date has passed.')
  expect(verdict.queryByText('Missing: Need C')).toBeNull() // the clause itself says it better
  const names = verdict.getAllByRole('button').map((b) => b.textContent)
  expect(names.filter((n) => n?.startsWith('Need'))).toEqual(['Need C, Evidence missing. Why C', 'Need B, Needs review. Why B'])
  expect(within(verdict.getByRole('complementary', { name: 'Do this first' })).getByText('Obtain: Need C')).toBeTruthy()
  fireEvent.click(verdict.getByRole('button', { name: /^Need B/ }))
  await screen.findByRole('heading', { name: 'Need B' })
  fireEvent.click(verdict.getByRole('button', { name: 'See all 3 steps' }))
  await waitFor(() => expect(location.hash).toBe('#/a/x/actions'))
})

test('an export says when it is ready, and says so when it fails', async () => {
  const a = analysis({ status: 'completed', readiness: { verdict: 'BID', headline: 'Ready', reasons: [], mandatory_total: 0, mandatory_supported: 0, complete: true } })
  let works = false
  vi.stubGlobal('fetch', vi.fn(async (url: string) => !url.includes('/export.') ? reply(a) : works ? new Response('%PDF', { headers: { 'content-disposition': 'attachment; filename="dossier.pdf"' } }) : reply({ detail: 'Busy' }, 503)))
  URL.createObjectURL = () => 'blob:x'
  URL.revokeObjectURL = () => {}
  const saved: string[] = []
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { saved.push(this.download) })
  openCheck()
  fireEvent.click(await screen.findByRole('button', { name: 'Dossier (PDF)' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Failed. Try again' }))
  expect(saved).toEqual([])
  works = true
  await screen.findByRole('button', { name: 'Failed. Try again' })
  fireEvent.click(screen.getByRole('button', { name: 'Failed. Try again' }))
  await screen.findByRole('button', { name: 'Downloaded' })
  expect(saved).toEqual(['dossier.pdf'])
})

test('sample files go through the same check as any other file, and the privacy note still has to be confirmed', async () => {
  const checked: string[] = []
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (url === '/api/samples') return reply([{ id: 'gaps', paths: [{ role: 'tender', path: 'tender/T.pdf' }, { role: 'vendor', path: 'v/GST.pdf' }] }])
    if (url === '/api/validate') { checked.push(((init!.body as FormData).get('file') as File).name); return reply({ pages: 1, unreadable_pages: [] }) }
    return new Response('%PDF')
  }))
  render(<NewAnalysis health={HEALTH} />)
  fireEvent.click(screen.getByRole('button', { name: 'Add sample files' }))
  await screen.findByText('Confirm the privacy note.')
  expect(checked.sort()).toEqual(['GST.pdf', 'T.pdf'])
  expect((screen.getByRole('button', { name: 'Start the check' }) as HTMLButtonElement).disabled).toBe(true)
})

test('an excerpt keeps every marked line in view and ignores a stray piece in the page header', () => {
  const header = { x: 0.1, y: 0.03, w: 0.1, h: 0.01 }
  const lines = [{ x: 0.2, y: 0.5, w: 0.7, h: 0.015 }, { x: 0.1, y: 0.52, w: 0.4, h: 0.015 }]
  expect(mainBoxes([header, ...lines])).toEqual(lines)
  const area = areaAround(lines)
  expect(area.y).toBeLessThan(0.5)
  expect(area.y + area.h).toBeGreaterThan(0.535)
  expect(area.x).toBeLessThan(0.1)
  expect(area.x + area.w).toBeGreaterThan(0.9)
  expect(areaAround(lines, 0.3).h).toBeCloseTo(0.3)
  expect(areaAround([{ x: 0, y: 0.97, w: 1, h: 0.02 }], 0.3)).toMatchObject({ x: 0, w: 1 })
})

test('a rendering error leaves a way out instead of a blank page', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  const a = analysis({ status: 'completed', requirements: [req('A')], findings: [find('A', 'unknown' as Status)], readiness: { verdict: 'BID', headline: 'Ready', reasons: [], mandatory_total: 1, mandatory_supported: 0, complete: true } })
  vi.stubGlobal('fetch', vi.fn(async () => reply(a)))
  openCheck()
  await screen.findByRole('heading', { name: 'This page could not be shown' })
  screen.getByRole('link', { name: 'BidProof home' })
})

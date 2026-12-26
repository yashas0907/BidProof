import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { byUrgency, daysBetween, formatDay } from './lib'
import { App } from './App'
import { NewAnalysis } from './pages/New'
import type { Analysis, Finding, Health, Requirement, Status } from './types'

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
afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); history.replaceState(null, '', '#/') })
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
  fireEvent.click(screen.getByRole('tab', { name: 'Clause by clause' }))
  await screen.findByText('The rules overruled the agent.')
  screen.getByText('Nothing in your upload proves this clause.')
})

test('the address opens one clause, and the arrow keys, tabs and page title follow it', async () => {
  const a = analysis({
    requirements: [req('3.1(a)'), req('B')], findings: [find('3.1(a)', 'not_met'), find('B', 'supported')], status: 'completed',
    readiness: { verdict: 'DONT_BID', headline: 'Not ready', reasons: [], mandatory_total: 2, mandatory_supported: 1, complete: true },
  })
  vi.stubGlobal('fetch', vi.fn(async () => reply(a)))
  openCheck('/a/x/proof/B')
  await screen.findByRole('heading', { name: 'Need B' })
  expect(document.title).toBe('Don’t bid | BidProof')
  fireEvent.keyDown(screen.getByRole('list', { name: 'Clauses' }), { key: 'ArrowUp' })
  await screen.findByRole('heading', { name: 'Need 3.1(a)' })
  expect(location.hash).toBe('#/a/x/proof/3.1(a)')
  fireEvent.click(screen.getByRole('tab', { name: 'Overview' }))
  await screen.findByRole('heading', { name: 'Compliance matrix' })
  fireEvent.click(screen.getByRole('button', { name: 'Clause B, Need B: Supported' }))
  await screen.findByRole('heading', { name: 'Need B' })
})

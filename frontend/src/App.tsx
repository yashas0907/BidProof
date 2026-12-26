import { useEffect, useState } from 'react'
import { getHealth } from './api'
import { ErrorPage } from './components/ErrorPage'
import { useRoute } from './lib'
import { AnalysisPage } from './pages/Analysis'
import { Home } from './pages/Home'
import { NewAnalysis } from './pages/New'
import type { Health } from './types'

export function App() {
  const route = useRoute()
  const [health, setHealth] = useState<Health | null>(null)
  useEffect(() => { getHealth().then(setHealth, () => setHealth(null)) }, [])
  const analysis = route.match(/^\/a\/([\w-]+)(?:\/(\w+))?(?:\/([^/]+))?$/)

  return (
    <div className="flex min-h-dvh flex-col">
      <a href="#main" onClick={(e) => { e.preventDefault(); document.getElementById('main')?.focus() }}
        className="sr-only focus:not-sr-only focus:absolute focus:left-3 focus:top-3 focus:z-10 focus:bg-paper focus:px-3 focus:py-2">Skip to content</a>
      <header className="border-b border-line bg-paper">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6">
          <a href="#/" className="flex min-h-11 items-center text-[1.6rem] font-bold tracking-tight" aria-label="BidProof home">
            Bid<span className="bg-[linear-gradient(transparent_52%,var(--color-mark)_52%,var(--color-mark)_90%,transparent_90%)] px-0.5">Proof</span>
          </a>
          <nav className="flex shrink-0 items-center sm:gap-3" aria-label="Main">
            <a href="#/samples" onClick={() => document.getElementById('sample-checks')?.scrollIntoView({ block: 'start' })} className="inline-flex min-h-11 items-center rounded-control px-3 font-semibold hover:text-stamp hover:underline">Samples</a>
            {route !== '/new' && <a href="#/new" className="btn btn-primary whitespace-nowrap px-3.5 sm:px-4">Check a tender</a>}
          </nav>
        </div>
      </header>
      <main id="main" tabIndex={-1} className="flex-1 outline-none">
        <ErrorPage key={analysis?.[1] ?? (route === '/new' ? 'new' : 'home')}>
          {analysis ? <AnalysisPage key={analysis[1]} id={analysis[1]} tab={analysis[2]} clause={analysis[3]} /> : route === '/new' ? <NewAnalysis health={health} /> : <Home health={health} toSamples={route === '/samples'} />}
        </ErrorPage>
      </main>
      <footer className="border-t border-line bg-paper">
        <p className="mx-auto max-w-7xl px-4 py-5 text-[0.95rem] text-soft sm:px-6">
          BidProof supports your decision. It does not give legal advice or decide eligibility. The tender documents and the procuring authority prevail.{' '}
          <a href="/THIRD_PARTY_NOTICES.txt" className="underline underline-offset-3 hover:text-ink">Licences</a>
        </p>
      </footer>
    </div>
  )
}

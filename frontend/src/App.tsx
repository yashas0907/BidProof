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
  useEffect(() => {
    getHealth().then(setHealth, () => setHealth(null))
    let left = 0
    const back = () => { // someone returns after a while: wake the server before they press anything
      if (document.hidden) left = Date.now()
      else if (left && Date.now() - left > 10 * 60_000) getHealth().then(setHealth, () => {})
    }
    document.addEventListener('visibilitychange', back)
    return () => document.removeEventListener('visibilitychange', back)
  }, [])
  const analysis = route.match(/^\/a\/([\w-]+)(?:\/(\w+))?(?:\/([^/]+))?$/)

  return (
    <div className="flex min-h-dvh flex-col">
      <a href="#main" onClick={(e) => { e.preventDefault(); document.getElementById('main')?.focus() }}
        className="sr-only focus:not-sr-only focus:absolute focus:left-3 focus:top-3 focus:z-40 focus:bg-white focus:px-3 focus:py-2">Skip to content</a>
      <header className={`on-desk ${analysis ? 'z-20 lg:sticky lg:top-0' : ''}`}>
        <div className="wrap flex h-16 items-center justify-between gap-2 short:h-14">
          <a href="#/" className="heading flex min-h-11 items-center text-[1.75rem]" aria-label="BidProof home">
            Bid<span className="relative isolate ml-[3px] px-[5px] text-ink"><span aria-hidden className="chisel absolute inset-x-0 inset-y-[0.06em] -z-10 bg-mark" />Proof</span>
          </a>
          <nav className="-mr-2.5 flex shrink-0 items-center gap-0.5 sm:gap-3" aria-label="Main">
            <a href="#/samples" onClick={() => document.getElementById('sample-checks')?.scrollIntoView({ block: 'start' })} className="inline-flex min-h-11 items-center rounded-control px-2.5 font-[640] underline-offset-8 hover:underline">Samples</a>
            <a href="#/new" aria-current={route === '/new' ? 'page' : undefined} className="inline-flex min-h-11 items-center whitespace-nowrap rounded-control px-2.5 font-[640] underline-offset-8 hover:underline aria-[current]:underline aria-[current]:decoration-2">Check a tender</a>
          </nav>
        </div>
      </header>
      <main id="main" tabIndex={-1} className="flex flex-1 flex-col outline-none">
        <ErrorPage key={analysis?.[1] ?? (route === '/new' ? 'new' : 'home')}>
          {analysis ? <AnalysisPage key={analysis[1]} id={analysis[1]} tab={analysis[2]} clause={analysis[3]} /> : route === '/new' ? <NewAnalysis health={health} /> : <Home health={health} toSamples={route === '/samples'} />}
        </ErrorPage>
      </main>
      <footer className="border-t border-line">
        <p className="wrap py-5 text-[0.95rem] text-soft">
          BidProof supports your decision. It does not give legal advice or decide eligibility. The tender documents and the procuring authority prevail.{' '}
          <a href="/THIRD_PARTY_NOTICES.txt" className="underline hover:text-ink">Licences</a>
        </p>
      </footer>
    </div>
  )
}

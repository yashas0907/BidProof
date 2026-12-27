import { useEffect, useLayoutEffect, useRef, useState } from 'react'

/** The place of an element inside the area the lines are drawn on. `x` and `y` are its middle. */
export interface Spot { left: number; right: number; top: number; bottom: number; x: number; y: number }
export type Point = [number, number]
export interface Tie {
  id: string; path: (at: (name: string) => Spot | null) => string | null
  color: string; width?: number; dashed?: boolean; dim?: boolean; delay?: number; under?: boolean
  /** A cross in the middle: the evidence is there, but the rule does not accept it. */
  cut?: boolean
}

/** A line through the points with rounded corners. */
export function bend(points: Point[], radius = 18): string {
  const p = points.filter((q, i) => !i || Math.hypot(q[0] - points[i - 1][0], q[1] - points[i - 1][1]) > 0.5)
  let d = `M${p[0].map(Math.round).join(' ')}`
  for (let i = 1; i < p.length - 1; i++) {
    const [[ax, ay], [bx, by], [cx, cy]] = [p[i - 1], p[i], p[i + 1]]
    const [inLength, outLength] = [Math.hypot(bx - ax, by - ay), Math.hypot(cx - bx, cy - by)]
    const r = Math.min(radius, inLength / 2, outLength / 2)
    const on = (x: number, y: number, length: number) => `${(bx + ((x - bx) / length) * r).toFixed(1)} ${(by + ((y - by) / length) * r).toFixed(1)}`
    d += ` L${on(ax, ay, inLength)} Q${bx.toFixed(1)} ${by.toFixed(1)} ${on(cx, cy, outLength)}`
  }
  return `${d} L${p.at(-1)!.map(Math.round).join(' ')}`
}

/** A soft S from the right side of one row to the left side of another. */
export function sweep([x1, y1]: Point, [x2, y2]: Point): string {
  const mid = (x1 + x2) / 2
  return `M${x1} ${y1} C${mid} ${y1} ${mid} ${y2} ${x2} ${y2}`
}

/** Elements call this when their size changes in a way the browser does not report, such as after an image has loaded. */
export const moved = () => { dispatchEvent(new Event('bidproof:moved')) }

/**
 * Draws lines between elements that carry `data-tie="name"`. The lines follow the real position of those elements, so they
 * always point at the marked words. They only repeat what the text says, so screen readers skip them.
 */
export function Ties({ ties }: { ties: Tie[] }) {
  const svg = useRef<SVGSVGElement>(null)
  const [paths, setPaths] = useState<Record<string, string>>({})

  function measure() {
    const root = svg.current?.parentElement
    if (!root) return
    const zero = root.getBoundingClientRect()
    const at = (name: string): Spot | null => {
      const el = root.querySelector<HTMLElement>(`[data-tie="${name}"]`)
      let box = el?.getBoundingClientRect()
      if (!el || !box || !box.width) return null
      if (el.dataset.lines) box = el.getClientRects()[0] // marked words can run over several lines: the line of ink starts at the first
      return { left: box.left - zero.left, right: box.right - zero.left, top: box.top - zero.top, bottom: box.bottom - zero.top,
        x: (box.left + box.right) / 2 - zero.left, y: (box.top + box.bottom) / 2 - zero.top }
    }
    const next: Record<string, string> = {}
    for (const t of ties) { const d = t.path(at); if (d) next[t.id] = d }
    setPaths((old) => (JSON.stringify(old) === JSON.stringify(next) ? old : next))
  }
  const latest = useRef(measure)
  useLayoutEffect(() => { latest.current = measure; measure() })
  useEffect(() => {
    const run = () => latest.current()
    const root = svg.current?.parentElement
    const watch = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(run)
    if (root) { watch?.observe(root); root.addEventListener('scroll', run, true) }
    addEventListener('resize', run)
    addEventListener('bidproof:moved', run)
    document.fonts?.ready.then(run)
    return () => { watch?.disconnect(); root?.removeEventListener('scroll', run, true); removeEventListener('resize', run); removeEventListener('bidproof:moved', run) }
  }, [])

  const layer = (list: Tie[], place: string, ref?: typeof svg) => (
    <svg ref={ref} aria-hidden className={`pointer-events-none absolute inset-0 size-full overflow-visible drop-shadow-[0_1.5px_1px_rgb(4_14_9/0.4)] ${place}`}>
      {list.map((t) => paths[t.id] && (
        <g key={t.id} className="transition-opacity duration-200" opacity={t.dim ? 0.16 : 1}>
          <path d={paths[t.id]} pathLength={t.dashed ? undefined : 1} fill="none" stroke={t.color} strokeWidth={t.width ?? 4}
            strokeDasharray={t.dashed ? '7 7' : undefined} className={t.dashed ? 'appear' : 'draw'} style={{ animationDelay: `${t.delay ?? 0}ms` }} />
          {t.cut && <Cut d={paths[t.id]} color={t.color} delay={(t.delay ?? 0) + 420} />}
        </g>
      ))}
    </svg>
  )
  return <>{layer(ties.filter((t) => t.under), 'z-0', undefined)}{layer(ties.filter((t) => !t.under), 'z-10', svg)}</>
}

/** Sits on the middle of an S, which is where its two ends average out. */
function Cut({ d, color, delay }: { d: string; color: string; delay: number }) {
  const n = d.match(/-?[\d.]+/g)!.map(Number)
  const [x, y] = [(n[0] + n.at(-2)!) / 2, (n[1] + n.at(-1)!) / 2]
  return (
    <g className="appear" style={{ animationDelay: `${delay}ms` }}>
      <circle cx={x} cy={y} r={10} fill="var(--color-desk)" stroke={color} strokeWidth={2.5} />
      <path d={`M${x - 3.5} ${y - 3.5}l7 7m0-7l-7 7`} stroke={color} strokeWidth={2.5} strokeLinecap="round" />
    </g>
  )
}

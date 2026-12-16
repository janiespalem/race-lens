import { useEffect, useRef, useState } from 'react'
import { getState } from '../../api/client'
import type { RaceState, Timeline, DriverState } from '../../api/types'
import { formatLapTime } from '../../lib/format'
import { gap, estimatedPair } from '../../lib/review'
import { compoundColor } from './teamColors'
import type { Lang } from './replayTypes'

type Props = {
  since?: number
  onPair: (ids: string[]) => void
  lang: Lang
  timeline: Timeline
  lap: number
  state: RaceState | null
  ids: string[]
  onSeek: (ms: number) => void
}

function change(now?: DriverState, prior?: DriverState) {
  if (!now || !prior) return ''
  const pit = now.pit_count > prior.pit_count
  const tyres = now.tyre_compound && prior.tyre_compound && now.tyre_compound !== prior.tyre_compound
  return (pit ? 'P' : '') + (tyres ? ' ' + now.tyre_compound?.[0] : '')
}

export function LapReview({ since, onPair, lang, timeline, lap, state, ids, onSeek }: Props) {
  const ru = lang === 'ru'
  const [all, setAll] = useState(false)
  const cache = useRef(new Map<number, RaceState | null>())
  const [, refresh] = useState(0)
  const [cursor, setCursor] = useState<number | null>(null)
  const [baseline, setBaseline] = useState<RaceState | null>(null)
  const first = all ? 1 : Math.max(1, lap - 6)
  useEffect(() => {
    if (since != null && state?.at_ms === since) setBaseline(state)
  }, [since, state])
  useEffect(() => {
    let cancelled = false
    const missing: number[] = []
    for (let n = lap - 1; n >= Math.max(1, first - 1); n--) {
      const t = timeline.lap_marks[n]
      if (t > timeline.lights_out_ms && !cache.current.has(t)) missing.push(t)
    }
    async function load() {
      while (!cancelled && missing.length) {
        const batch = missing.splice(0, 2)
        const frames = await Promise.all(batch.map((t) => getState(timeline.session_id, t).catch(() => null)))
        if (cancelled) return
        batch.forEach((t, i) => cache.current.set(t, frames[i]))
        refresh((v) => v + 1)
      }
    }
    void load()
    return () => {
      cancelled = true
    }
  }, [first, lap, timeline])
  if (!state || !lap) return null
  const order = state.classification.filter((id) => !state.drivers[id].retired)
  const a = ids[0] ?? order[0]
  const b = ids[1] ?? order[order.indexOf(a) + 1] ?? order[0]
  if (!a || !b || a === b)
    return <p>{ru ? 'Для сравнения нужны два пилота.' : 'Two drivers needed for comparison.'}</p>
  const points = Array.from({ length: lap - first + 1 }, (_, i) => {
    const n = first + i
    const ms = n === lap ? state.at_ms : timeline.lap_marks[n]
    const frame = n === lap ? state : cache.current.get(ms)
    const prev = cache.current.get(timeline.lap_marks[n - 1])
    const A = frame?.drivers[a],
      B = frame?.drivers[b]
    const changes = [change(A, prev?.drivers[a]), change(B, prev?.drivers[b])]
    return {
      n,
      ms,
      A,
      B,
      changes,
      value: gap(A, B),
      estimate: estimatedPair(A, B),
      waiting: ms != null && frame === undefined,
    }
  })
  const target = points.find((p) => p.n === cursor) ?? points[points.length - 1]
  const prior = baseline && baseline.at_ms === since && baseline.at_ms < state.at_ms ? baseline.drivers : null
  const before = gap(prior?.[a], prior?.[b])
  const unit = ru ? 'с' : 's'
  const fmt = (v: number, estimated = false) =>
    (estimated ? '≈' : '') + (v > 0 ? '+' : '') + v.toFixed(estimated ? 2 : 3)
  const values = points.flatMap((p) => (p.value == null ? [] : [p.value]))
  const min = values.length ? Math.min(...values) : 0,
    max = values.length ? Math.max(...values) : 0
  const band = Math.max(0.1, max - min)
  const low = min - band * 0.08,
    high = max + band * 0.08
  const y = (v: number) => 8 + (84 * (high - v)) / (high - low)
  const x = (n: number) => (lap === first ? 100 : (100 * (n - first)) / (lap - first))
  const line = points
    .map((p, i) =>
      p.value == null ? '' : (points[i - 1]?.value == null ? 'M' : 'L') + x(p.n) + ' ' + y(p.value),
    )
    .join(' ')
  const value =
    target.value == null ? (target.waiting ? '…' : '—') : fmt(target.value, target.estimate) + ' ' + unit
  const labels = points.filter(
    (p) =>
      p.n === lap ||
      p.n === first ||
      ((p.n - first) % Math.ceil(points.length / 6) === 0 && lap - p.n >= points.length / 10),
  )
  const pivot = target.n === lap && cursor == null
  const pending = points.some((p) => p.waiting)
  const title = ru ? 'Разрыв B − A' : 'Gap B − A'
  function setPoint(e: React.PointerEvent<HTMLDivElement>) {
    const box = e.currentTarget.getBoundingClientRect()
    setCursor(
      Math.max(
        first,
        Math.min(lap, first + Math.round(((e.clientX - box.left) / box.width) * (lap - first))),
      ),
    )
  }
  return (
    <section className="lap-review">
      <div className="review-head">
        {ids.length < 2 ? (
          <button
            className="suggest"
            onClick={() => {
              setCursor(null)
              onPair([a, b])
            }}
          >
            {ru ? 'Сравнить' : 'Compare'} {a} / {b}
          </button>
        ) : (
          <strong>
            {a} / {b}
          </strong>
        )}
        <span>
          <span className="review-title">{title} </span>
          <b>{value}</b>
        </span>
        <button
          className="review-scope"
          aria-pressed={all}
          onClick={() => {
            setAll(!all)
            setCursor(null)
          }}
        >
          {all ? (ru ? '7 кругов' : '7 laps') : ru ? 'Все круги' : 'All laps'}
        </button>
      </div>
      <div className="graph-area">
        {values.length > 0 &&
          [high, ...(y(0) > 32 && y(0) < 68 ? [0] : []), low].map((level) => (
            <span className="graph-tick" key={level} style={{ top: y(level) + '%' }}>
              {Number(level.toFixed(band < 0.5 ? 2 : 1))}
            </span>
          ))}
        <div
          className="gap-chart"
          role="slider"
          aria-label={title + ', ' + unit}
          tabIndex={0}
          aria-valuemin={first}
          aria-valuemax={lap}
          aria-valuenow={target.n}
          aria-valuetext={(ru ? 'Круг ' : 'Lap ') + target.n + ' · ' + value}
          onPointerMove={setPoint}
          onPointerDown={setPoint}
          onPointerLeave={() => setCursor(null)}
          onBlur={() => setCursor(null)}
          onKeyDown={(e) => {
            if (['ArrowLeft', 'ArrowRight', 'Home', 'End', 'Enter', ' '].includes(e.key)) {
              e.preventDefault()
              e.stopPropagation()
              if (e.key === 'Enter' || e.key === ' ') {
                if (target.ms != null) onSeek(target.ms)
                return
              }
              setCursor(
                e.key === 'Home'
                  ? first
                  : e.key === 'End'
                    ? lap
                    : Math.max(first, Math.min(lap, target.n + (e.key === 'ArrowLeft' ? -1 : 1))),
              )
            }
          }}
          onClick={(e) => {
            const bounds = e.currentTarget.getBoundingClientRect()
            const pt = points[Math.round(((e.clientX - bounds.left) / bounds.width) * (points.length - 1))]
            if (pt?.ms != null && pt.n !== lap) onSeek(pt.ms)
          }}
        >
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            <path className="chart-rule" d="M0 8H100M0 92H100" />
            {values.length > 0 && low <= 0 && high >= 0 && (
              <path className="chart-zero" d={'M0 ' + y(0) + 'H100'} />
            )}
            <path className="chart-line" d={line} />
          </svg>
          {points.map((p, i) => (
            <div className="chart-sample" key={p.n} style={{ left: x(p.n) + '%' }}>
              {p.value != null && (
                <i className={p === target ? 'current' : ''} style={{ top: y(p.value) + '%' }} />
              )}
              {p.changes.some(Boolean) && (
                <em
                  className="chart-pit"
                  style={{ borderColor: compoundColor((p.changes[0] ? p.A : p.B)?.tyre_compound) }}
                >
                  {p.changes.some((c) => c.includes('P')) ? 'P' : p.changes.join('').trim()}
                </em>
              )}
              {labels.includes(p) && (
                <small>
                  {i === 0 && points.length > 1 ? (ru ? 'К' : 'L') : ''}
                  {p.n}
                </small>
              )}
            </div>
          ))}
          <div className="chart-cursor" style={{ left: x(target.n) + '%' }} />
          {values.length < 2 && (
            <span className="chart-wait">
              {pending
                ? ru
                  ? 'Загрузка кругов…'
                  : 'Loading laps…'
                : ru
                  ? 'Ждём замеры разрыва'
                  : 'Waiting for timing samples'}
            </span>
          )}
        </div>
      </div>
      <div className="review-foot">
        <b>
          {ru ? 'К' : 'L'}
          {target.n}
        </b>
        {[target.A, target.B].map((driver, i) => (
          <span key={i}>
            {i ? b : a} {formatLapTime(driver?.last_lap_ms)} · {driver?.tyre_compound?.[0] ?? '–'}
            {driver?.tyre_age_laps ?? ''} P{driver?.pit_count ?? '–'}
          </span>
        ))}
      </div>
      {pivot && prior && ids.length === 2 ? (
        <small className="episode-delta">
          {before != null && target.value != null && (
            <span>
              Δ {fmt(target.value - before, target.estimate || estimatedPair(prior[a], prior[b]))} {unit}
            </span>
          )}
          {[a, b].map((id) => (
            <span key={id}>
              {id} P{prior[id]?.rank ?? '–'} → P{state.drivers[id]?.rank ?? '–'}{' '}
              {change(state.drivers[id], prior[id])}
            </span>
          ))}
        </small>
      ) : (
        <small className="graph-note">
          {target.estimate
            ? ru
              ? '≈ Оценка по телеметрии'
              : '≈ Telemetry estimate'
            : target.changes.some(Boolean)
              ? target.changes.map((c, i) => (c ? (i ? b : a) + ' ' + c : '')).join(' ')
              : ru
                ? 'По кругам · P — пит-стоп · нажмите для перехода'
                : 'By lap · P = pit stop · click to seek'}
        </small>
      )}
    </section>
  )
}

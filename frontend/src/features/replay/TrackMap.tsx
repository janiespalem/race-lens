import React, { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { TrackData } from '../../api/client'
import { getLiveTrack, getTrack } from '../../api/client'
import type { Battle, DriverState, RecentPass } from '../../api/types'
import { mapLayout } from '../../lib/mapLayout'
import type { PositionsData } from '../../lib/liveGaps'
import { compoundLabel } from '../../lib/stints'
import { hasFinishedRace } from '../../lib/trackInterpolation'
import { isRetryableLiveTrackError, LIVE_TRACK_RETRY_MS } from '../../lib/liveTrack'
import { teamColor } from './teamColors'

import { useTrackAnimation } from './useTrackAnimation'
import type { Lang } from './replayTypes'

type Props = {
  lang?: Lang
  sessionId: string | null
  atMs: number
  playing: boolean
  playbackSpeed: number
  drivers: Record<string, DriverState>
  classification: string[]
  totalLaps?: number | null
  sessionStatus?: string
  controlMode?: string
  sectorFlags?: Record<string, 'yellow' | 'double_yellow'>
  /** Session time (ms) when current neutralisation started — for elapsed timer in badge. */
  neutralizationStartMs?: number | null
  selectedIds?: string[]

  positionsData: PositionsData | null
  /** Active battles for on-map highlights */
  battles?: Battle[]
  /** Overtakes in the last ~20s of session time — drives the on-map overtake flash. */
  recentPasses?: RecentPass[]
  onSelectDriver?: (id: string) => void
  presented?: { current: number }
  live?: boolean
}

/** How long the overtake flash ring stays on a driver after their pass. */
const OVERTAKE_FLASH_MS = 3_000

export const TrackMap = React.memo(function TrackMap({
  lang = 'en',
  sessionId,
  atMs,
  playing,
  playbackSpeed,
  drivers,
  classification,
  totalLaps,
  sessionStatus,
  controlMode,
  onSelectDriver,
  selectedIds = [],
  positionsData,
  recentPasses = [],
  presented,
  live = false,
}: Props) {
  const [trackData, setTrackData] = useState<TrackData | null>(null)
  const [trackError, setTrackError] = useState(false)

  // Overtake flash: a white ring pulses on the `ahead` driver for OVERTAKE_FLASH_MS
  // after their pass. Keyed by ahead+at_ms so each pass event triggers the flash
  // exactly once, even though the same recentPasses entry arrives on every frame
  // for ~20s (the backend's attention window).
  const [flashingIds, setFlashingIds] = useState<Set<string>>(new Set())
  const seenPassKeysRef = useRef<Set<string>>(new Set())
  const flashTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map())
  const previousFrameRef = useRef<{ atMs: number; sessionId: string | null; live: boolean } | null>(null)

  useEffect(() => {
    const previous = previousFrameRef.current
    // Rewind starts a new replay viewing epoch. Live timestamp corrections do
    // not: replaying their recent passes would flash the same overtake twice.
    if (
      previous &&
      (previous.sessionId !== sessionId || previous.live !== live || (!live && atMs < previous.atMs))
    ) {
      seenPassKeysRef.current.clear()
      for (const timer of flashTimersRef.current.values()) clearTimeout(timer)
      flashTimersRef.current.clear()
      setFlashingIds((ids) => (ids.size ? new Set() : ids))
    }
    previousFrameRef.current = { atMs, sessionId, live }
    for (const p of recentPasses) {
      // A seek can reach the map before the old recentPasses array is replaced.
      if (!live && p.at_ms > atMs) continue
      const key = `${p.ahead}:${p.at_ms}`
      if (seenPassKeysRef.current.has(key)) continue
      seenPassKeysRef.current.add(key)

      setFlashingIds((prev) => {
        if (prev.has(p.ahead)) return prev
        const next = new Set(prev)
        next.add(p.ahead)
        return next
      })

      const existingTimer = flashTimersRef.current.get(p.ahead)
      if (existingTimer !== undefined) clearTimeout(existingTimer)
      const timer = setTimeout(() => {
        if (flashTimersRef.current.get(p.ahead) !== timer) return
        setFlashingIds((prev) => {
          if (!prev.has(p.ahead)) return prev
          const next = new Set(prev)
          next.delete(p.ahead)
          return next
        })
        flashTimersRef.current.delete(p.ahead)
      }, OVERTAKE_FLASH_MS)
      flashTimersRef.current.set(p.ahead, timer)
    }
  }, [atMs, live, recentPasses, sessionId])

  // Clear any pending flash timers on unmount so they never fire against a dead component.
  useEffect(() => {
    const timers = flashTimersRef.current
    const seen = seenPassKeysRef.current
    return () => {
      for (const t of timers.values()) clearTimeout(t)
      timers.clear()
      seen.clear()
      previousFrameRef.current = null
    }
  }, [])

  // Fetch track data whenever session changes
  useEffect(() => {
    let cancelled = false
    let retryTimer: ReturnType<typeof setTimeout> | null = null
    setTrackData(null)
    setTrackError(false)
    if (!live && !sessionId) return

    const loadTrack = () => {
      const request = live ? getLiveTrack() : getTrack(sessionId!)
      request
        .then((d) => {
          if (!cancelled) setTrackData(d)
        })
        .catch((error: unknown) => {
          if (cancelled) return
          if (live && isRetryableLiveTrackError(error)) {
            retryTimer = setTimeout(loadTrack, LIVE_TRACK_RETRY_MS)
            return
          }
          setTrackError(true)
        })
    }

    loadTrack()
    return () => {
      cancelled = true
      if (retryTimer) clearTimeout(retryTimer)
    }
  }, [live, sessionId])

  const status = controlMode ?? sessionStatus ?? ''
  const [full, setFull] = useState(false)
  const exit = useRef<HTMLButtonElement>(null)
  const wasFull = useRef(false)
  useEffect(() => {
    if (full || wasFull.current) exit.current?.focus()
    wasFull.current = full
    if (!full) return
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setFull(false)
      }
      if (e.key === 'Tab') {
        const last = exit.current?.closest('.map')?.querySelectorAll<SVGElement>('g[visibility=visible]')
        const first = exit.current?.closest('.map')?.querySelector('button')
        const end = last?.length ? last[last.length - 1] : exit.current
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault()
          end?.focus()
        } else if (!e.shiftKey && document.activeElement === end) {
          e.preventDefault()
          first?.focus()
        }
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [full])
  const canvas = useRef<SVGSVGElement>(null)
  const [size, setSize] = useState({ width: 600, height: 400 })
  const [codes, setCodes] = useState(false)
  const [hover, setHover] = useState<string | null>(null)
  useEffect(() => {
    if (!canvas.current) return
    const resize = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect
      if (width && height) setSize({ width, height })
    })
    resize.observe(canvas.current)
    return () => resize.disconnect()
  }, [full])
  const layout = React.useMemo(() => mapLayout(trackData, size.width, size.height), [trackData, size])
  const { registerCar } = useTrackAnimation({
    presented,
    layout,
    atMs,
    playing,
    playbackSpeed,
    positionsData,
    progressPath: trackData?.progress_points,
  })

  const ru = lang === 'ru'
  const ids = React.useMemo(
    () =>
      Array.from(new Set([...classification, ...Object.keys(positionsData?.drivers ?? {})])).filter(
        (id) => !drivers[id]?.retired && !hasFinishedRace(drivers[id]?.laps_completed, totalLaps),
      ),
    [classification, positionsData, drivers, totalLaps],
  )
  const idx = positionsData ? Math.floor((atMs - positionsData.start_ms) / positionsData.tick_ms) : -1
  const count = ids.filter(
    (id) =>
      positionsData?.drivers[id]?.[idx] != null ||
      (trackData?.progress_points && positionsData?.progress?.[id]?.[idx] != null),
  ).length
  const detail = hover ? drivers[hover] : null
  const stroke =
    status === 'red_flag' ? '#ff6464' : status === 'safety_car' || status === 'vsc' ? '#ffcb48' : '#cad4d1'
  const gapStart = React.useMemo(() => {
    if (!positionsData || idx < 0 || !ids.length || count === ids.length) return null
    let i = idx
    const incomplete = (n: number) =>
      ids.some(
        (id) =>
          positionsData.drivers[id]?.[n] == null &&
          (!trackData?.progress_points || positionsData.progress?.[id]?.[n] == null),
      )
    while (i > 0 && i > idx - 120 && incomplete(i - 1)) i--
    return Math.floor(((idx - i) * positionsData.tick_ms) / 1000)
  }, [positionsData, idx, ids, count, trackData])
  const label = trackError
    ? ru
      ? 'Нет контура трассы'
      : 'Track unavailable'
    : !trackData
      ? ru
        ? 'Загрузка трассы…'
        : 'Loading circuit…'
      : !positionsData
        ? ru
          ? 'Нет координат'
          : 'No coordinates'
        : !ids.length && sessionStatus === 'finished'
          ? ru
            ? 'Финиш'
            : 'Finished'
          : !count
            ? ru
              ? 'Нет точек на этой отметке'
              : 'No samples at this time'
            : (ru ? 'Телеметрия' : 'Telemetry') +
              ' · ' +
              count +
              '/' +
              ids.length +
              (count < ids.length ? (ru ? ' · пропуски' : ' · gaps') : '')
  const map = (
    <div
      className={'map' + (full ? ' full' : '')}
      role={full ? 'dialog' : undefined}
      aria-modal={full || undefined}
    >
      <div className="map-tools">
        <span>
          {label}
          {gapStart != null && gapStart > 0 ? ' ≥ ' + gapStart + (ru ? ' с' : ' s') : ''}
        </span>
        <button aria-pressed={codes} onClick={() => setCodes((v) => !v)}>
          {ru ? 'Коды' : 'Codes'}
        </button>
        <button
          ref={exit}
          onClick={() => {
            setHover(null)
            setFull(!full)
          }}
        >
          {full ? (ru ? 'Свернуть' : 'Exit') : ru ? 'На весь экран' : 'Full screen'}
        </button>
      </div>
      {detail && (
        <div className="map-detail" role="status">
          <b>
            {hover} · P{detail.rank ?? detail.position ?? '—'}
          </b>
          <span>
            {compoundLabel(detail.tyre_compound, lang)} · {detail.tyre_age_laps ?? '—'} {ru ? 'кр.' : 'laps'}
          </span>
          <span>
            {detail.rank === 1
              ? ru
                ? 'Лидер'
                : 'Leader'
              : (ru ? 'Интервал ' : 'Interval ') +
                (detail.interval_s == null
                  ? '—'
                  : (detail.estimated_interval ? '≈' : '') +
                    detail.interval_s.toFixed(detail.estimated_interval ? 2 : 3) +
                    (ru ? ' с' : ' s'))}
          </span>
        </div>
      )}
      <svg
        ref={canvas}
        viewBox={`0 0 ${size.width} ${size.height}`}
        fill="none"
        aria-label={ru ? 'Карта трассы' : 'Circuit map'}
      >
        {trackData && (
          <>
            <path d={layout.path} stroke="#3b4c4e" strokeWidth={6} strokeLinejoin="round" />
            <path d={layout.path} stroke={stroke} strokeWidth={2.8} strokeLinejoin="round" />
            {layout.pit && (
              <polyline points={layout.pit} stroke="#8bb4af" strokeWidth="1.6" strokeLinejoin="round" />
            )}
            {layout.flag && <line {...layout.flag} stroke="#fff" strokeWidth={4} strokeDasharray="2 2" />}
            {layout.splits.map(([x, y], i) => (
              <circle key={i} cx={x} cy={y} r={3} stroke="#192326" strokeWidth={1.5} fill="#75e2ce" />
            ))}
            {layout.marks.map(({ x, y, text, kind }) => (
              <text key={text} x={x} y={y} className={'map-mark ' + kind}>
                {text}
              </text>
            ))}
          </>
        )}
        {[...ids]
          .sort((a, b) => selectedIds.indexOf(a) - selectedIds.indexOf(b))
          .map((id) => {
            const slot = selectedIds.indexOf(id)
            const active = slot >= 0
            const leader = id === classification[0]
            const name = active ? (slot ? 'B ' : 'A ') + id : id
            const priority = active ? 3 - slot : leader ? 1 : 0
            return (
              <g
                key={id}
                role="button"
                aria-label={name}
                aria-pressed={active}
                tabIndex={0}
                ref={registerCar(id)}
                visibility="hidden"
                data-priority={priority}
                onMouseEnter={() => setHover(id)}
                onMouseLeave={() => setHover(null)}
                onFocus={() => setHover(id)}
                onBlur={() => setHover(null)}
                onClick={() => onSelectDriver?.(id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    onSelectDriver?.(id)
                  }
                }}
              >
                <circle r={10} fill="transparent" />
                {flashingIds.has(id) && (
                  <circle className="overtake-ring" r="9" stroke="#fff" strokeWidth="1.5" />
                )}
                {active && (
                  <circle r="7" stroke={slot ? '#fff' : '#75e2ce'} strokeWidth="1.6" fill="#192326" />
                )}
                {leader ? (
                  <path d="M0 -6 L6 0 L0 6 L-6 0 Z" fill={teamColor(id)} stroke="#fff" strokeWidth="1.4" />
                ) : (
                  <circle
                    r={active ? 4.7 : size.width < 440 ? 3.3 : 4.1}
                    stroke="#0f1719"
                    strokeWidth="1.5"
                    fill={teamColor(id)}
                  />
                )}
                {(active || leader || codes || hover === id) && (
                  <text className="map-code" fill={active && !slot ? '#75e2ce' : '#fff'}>
                    {leader && !active ? 'P1 ' + id : name}
                  </text>
                )}
              </g>
            )
          })}
      </svg>
    </div>
  )
  return full ? createPortal(map, document.body) : map
})

import type { Lang } from './replayTypes'
import { useMemo, useRef, useState, useEffect } from 'react'
import { categories, clusterMoments, pastMoments, type Moment } from '../../lib/raceEvents'
import type { RaceMarker, Timeline, FeedItem } from '../../api/types'
import { formatRaceTime } from '../../lib/format'
import type { LivePhase } from '../../lib/liveStatus'

type Speed = 1 | 5 | 10
const SPEEDS: Speed[] = [1, 5, 10]

type Props = {
  lang?: Lang
  timeline: Timeline | null
  atMs: number
  playing: boolean
  speed: Speed
  markers?: RaceMarker[]
  feed?: FeedItem[]
  onMoment?: (ids: string[], ms: number) => void
  /** When false (live mode) the scrub rail is disabled and speed controls hidden. */
  canScrub?: boolean
  /** Session clock string shown in live mode (e.g. "LAP 42"). */
  liveLabel?: string | null
  livePhase?: LivePhase
  liveBadge?: string
  liveDetail?: string
  voice?: boolean
  onVoice?: (v: boolean) => void
  onScrub: (ms: number) => void
  onPlay: () => void
  onPause: () => void
  onSpeed: (s: Speed) => void
}

export function ReplayDeck({
  lang = 'en',
  timeline,
  atMs,
  playing,
  speed,
  markers = [],
  feed = [],
  onMoment,
  voice,
  onVoice,
  canScrub = true,
  liveLabel,
  livePhase = 'connecting',
  liveBadge = lang === 'ru' ? 'ПОДКЛЮЧЕНИЕ' : 'CONNECTING',
  liveDetail = lang === 'ru' ? 'ПОДКЛЮЧЕНИЕ К ХРОНОМЕТРАЖУ' : 'OPENING LIVE TIMING',
  onScrub,
  onPlay,
  onPause,
  onSpeed,
}: Props) {
  const startMs = timeline?.start_ms ?? 0
  const endMs = timeline?.end_ms ?? 0
  const duration = endMs - startMs || 1

  const progress = Math.min(Math.max((atMs - startMs) / duration, 0), 1)
  const cursorPct = progress * 100
  const lightsOutMs = timeline?.lights_out_ms ?? 0
  const inFormation = atMs < lightsOutMs
  const positionLabel = (inFormation ? '−' : '') + formatRaceTime(Math.abs(atMs - lightsOutMs))
  const ru = lang === 'ru'
  const rail = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(500)
  const [hint, setHint] = useState<Moment | null>(null)
  useEffect(() => {
    if (!rail.current) return
    const resize = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width))
    resize.observe(rail.current)
    return () => resize.disconnect()
  }, [canScrub])
  const ticks = useMemo(
    () =>
      clusterMoments(
        pastMoments(markers, feed, atMs, lang).filter((m) => m.ms > lightsOutMs),
        (duration * (width < 400 ? 32 : 21)) / Math.max(1, width),
      ),
    [markers, feed, atMs, lang, lightsOutMs, duration, width],
  )
  const pct = (ms: number) => (100 * (ms - startMs)) / duration + '%'
  return (
    <div className={`deck${canScrub ? '' : ' deck-live'}`}>
      {canScrub ? (
        <div className="deck-shell">
          <button
            className={`deck-transport${playing ? ' is-playing' : ''}`}
            type="button"
            onClick={playing ? onPause : onPlay}
            disabled={!timeline}
            aria-label={
              lang === 'ru'
                ? playing
                  ? 'Приостановить повтор'
                  : 'Воспроизвести повтор'
                : playing
                  ? 'Pause replay'
                  : 'Play replay'
            }
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              {playing ? <path d="M7 5h3v14H7zm7 0h3v14h-3z" /> : <path d="m8 5 11 7-11 7z" />}
            </svg>
          </button>

          {[-10, 10].map((delta) => (
            <button
              key={delta}
              className="skip"
              disabled={!timeline || (delta < 0 ? atMs <= startMs : atMs >= endMs)}
              onClick={() => onScrub(atMs + delta * 1000)}
            >
              {delta > 0 ? '+' : '−'}10 {ru ? 'с' : 's'}
            </button>
          ))}
          <div className="deck-timeline">
            <output className="deck-position">{positionLabel}</output>
            <div ref={rail} className="rail">
              <div className="rail-line">
                <i style={{ width: cursorPct + '%' }} />
              </div>
              {ticks.map((m) => (
                <button
                  type="button"
                  className={'rail-event kind-' + m.kind}
                  key={m.ms}
                  aria-label={formatRaceTime(m.ms - lightsOutMs) + ' · ' + m.text}
                  onPointerEnter={() => setHint(m)}
                  onPointerLeave={() => setHint(null)}
                  onBlur={() => setHint(null)}
                  onFocus={() => setHint(m)}
                  onClick={() => {
                    setHint(null)
                    if (onMoment) onMoment(m.drivers, m.ms)
                    else onScrub(Math.max(startMs, m.ms - 8000))
                  }}
                  style={{ left: pct(m.ms) }}
                >
                  <i />
                </button>
              ))}
              {hint && hint.ms <= atMs && (
                <div
                  className="rail-hint"
                  style={{ left: `clamp(min(50%, 130px),${pct(hint.ms)},max(50%,100% - 130px))` }}
                >
                  <b>
                    {formatRaceTime(hint.ms - lightsOutMs)} · {categories[hint.kind][ru ? 0 : 1]}
                  </b>
                  <br />
                  {hint.text}
                </div>
              )}
            </div>
            <input
              className="deck-range"
              type="range"
              min={startMs}
              max={endMs}
              step={1}
              onKeyDown={(e) => {
                if (['ArrowLeft', 'ArrowRight'].includes(e.key)) {
                  e.preventDefault()
                  onScrub(atMs + (e.key === 'ArrowRight' ? 1000 : -1000))
                }
              }}
              value={atMs}
              onChange={(event) => onScrub(Number(event.currentTarget.value))}
              disabled={!timeline}
              aria-label={lang === 'ru' ? 'Позиция повтора' : 'Replay position'}
              aria-valuetext={positionLabel}
            />
          </div>

          <div className="deck-options">
            <div
              className="deck-speeds"
              role="group"
              aria-label={lang === 'ru' ? 'Скорость повтора' : 'Replay speed'}
            >
              {SPEEDS.map((s) => (
                <button
                  key={s}
                  type="button"
                  className={`deck-speed${speed === s ? ' on' : ''}`}
                  onClick={() => onSpeed(s)}
                  aria-pressed={speed === s}
                >
                  {s}×
                </button>
              ))}
            </div>
          </div>
        </div>
      ) : (
        <div className="deck-live-state" role="status">
          <span className={`live-badge live-badge--${livePhase}`}>{liveBadge}</span>
          <strong>{liveLabel ?? liveDetail}</strong>
          <small>
            {liveLabel
              ? liveDetail
              : lang === 'ru'
                ? 'ВОСПРОИЗВЕДЕНИЕ ВПЕРЁД · БЕЗ ПЕРЕМОТКИ'
                : 'PLAY-FORWARD · NO REPLAY SCRUB'}
          </small>
        </div>
      )}
      {onVoice && (
        <button className="voice" aria-pressed={voice} onClick={() => onVoice(!voice)}>
          {ru ? 'Голос' : 'Voice'} {voice ? '✓' : '–'}
        </button>
      )}
    </div>
  )
}

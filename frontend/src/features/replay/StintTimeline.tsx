/**
 * StintTimeline — per-driver tyre strategy bars (compound-coloured, width = laps).
 * The whole race strategy at a glance. Live data arrives with each snapshot.
 */
import { getLiveStints, getStints } from '../../api/client'
import type { StintsResponse, DriverState } from '../../api/types'
import { clipStints, compoundLabel, showStintLabel } from '../../lib/stints'
import { compoundColor } from './teamColors'
import { useAsync } from './useAsync'

type Props = {
  lang?: 'en' | 'ru'
  sessionId: string | null
  live?: boolean
  liveData?: StintsResponse | null
  currentLap: number
  drivers?: Record<string, DriverState>
  selectedIds?: string[]
  /** Current classification order (driver ids) to sort rows by; falls back to map order. */
  order?: string[]
  onSelectDriver?: (id: string) => void
}

export function StintTimeline({
  lang = 'en',
  sessionId,
  live = false,
  liveData = null,
  currentLap,
  order,
  drivers,
  selectedIds = [],
  onSelectDriver,
}: Props) {
  const fetched = useAsync<StintsResponse>(
    () => (live ? getLiveStints() : getStints(sessionId!)),
    [live, sessionId],
    !liveData,
  )
  const data = liveData ?? fetched.data
  const { loading, error } = fetched

  if (loading)
    return (
      <div className="stints stints-state">{lang === 'ru' ? 'Загрузка отрезков…' : 'Loading stints…'}</div>
    )
  if (!data || error || data.total_laps <= 0)
    return <div className="stints stints-state">{lang === 'ru' ? 'Нет данных о шинах' : 'No tyre data'}</div>
  const total = Math.min(data.total_laps, Math.max(1, currentLap))
  const visible = (id: string) =>
    clipStints(data.stints[id], Math.min(total, (drivers?.[id]?.laps_completed ?? total) + 1))
  const unit = lang === 'ru' ? 'К' : 'L'
  const ruler = [
    ...new Set([1, Math.ceil(total / 4), Math.ceil(total / 2), Math.ceil((total * 3) / 4), total]),
  ]

  const ids = Object.keys(data.stints).filter(
    (id) => currentLap > 0 && visible(id).length > 0 && (!drivers || !!drivers[id]),
  )
  if (ids.length === 0)
    return <div className="stints stints-state">{lang === 'ru' ? 'Нет данных о шинах' : 'No tyre data'}</div>
  const sorted = order
    ? [...ids].sort((a, b) => {
        if (selectedIds.includes(a) || selectedIds.includes(b))
          return (
            (selectedIds.includes(a) ? selectedIds.indexOf(a) : 2) -
            (selectedIds.includes(b) ? selectedIds.indexOf(b) : 2)
          )
        const ia = order.indexOf(a)
        const ib = order.indexOf(b)
        return (ia < 0 ? 999 : ia) - (ib < 0 ? 999 : ib)
      })
    : ids

  return (
    <div className="stints">
      <div className="stints-head">
        <b>{lang === 'ru' ? 'Отрезки по кругам' : 'Stints by lap'}</b>
        <span>{lang === 'ru' ? 'Текущая шина · возраст' : 'Current tyre · age'}</span>
      </div>
      <div className="stint-ruler">
        <span />
        <span className="stint-axis">
          {ruler.map((n) => (
            <small key={n} style={{ left: ((n - 0.5) / total) * 100 + '%' }}>
              {unit}
              {n}
            </small>
          ))}
        </span>
      </div>
      <div className="stints-rows">
        {sorted.map((id) => (
          <div
            className={`stint-row${onSelectDriver ? ' stint-row-action' : ''}`}
            key={id}
            aria-pressed={onSelectDriver ? selectedIds.includes(id) : undefined}
            role={onSelectDriver ? 'button' : undefined}
            tabIndex={onSelectDriver ? 0 : undefined}
            onClick={onSelectDriver ? () => onSelectDriver(id) : undefined}
            onKeyDown={
              onSelectDriver
                ? (event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault()
                      onSelectDriver(id)
                    }
                  }
                : undefined
            }
          >
            <span className="stint-drv">{id}</span>
            <span
              className="stint-bar"
              aria-label={
                lang === 'ru'
                  ? `Стратегия ${id} к кругу ${currentLap} из ${total}`
                  : `${id} strategy through lap ${currentLap} of ${total}`
              }
            >
              {visible(id).map((s, i) => (
                <span
                  key={i}
                  className="stint-seg"
                  style={{
                    left: `${((s.start_lap - 1) / total) * 100}%`,
                    width: `${(s.laps / total) * 100}%`,
                    background: compoundColor(s.compound),
                  }}
                  title={`${compoundLabel(s.compound, lang)} · ${lang === 'ru' ? 'К' : 'L'}${s.start_lap}-${s.end_lap} (${s.laps})`}
                >
                  {showStintLabel(s.laps, total) && (
                    <span className="stint-seg-lbl">
                      {s.compound?.[0]} {s.laps}
                    </span>
                  )}
                </span>
              ))}
            </span>
            <span className="stint-age">
              {drivers?.[id]?.tyre_compound?.[0] ?? '–'} · {drivers?.[id]?.tyre_age_laps ?? '–'}
            </span>
          </div>
        ))}
      </div>
    </div>
  )
}

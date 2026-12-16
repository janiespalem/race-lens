import { memo, useEffect, useRef, useState } from 'react'
import type { Lang } from './replayTypes'
import type { Battle, DriverState } from '../../api/types'
import { formatLapTime } from '../../lib/format'
import { teamColor } from './teamColors'
import { battlePair } from '../../lib/battles'

type Props = {
  lang?: Lang
  rows: ({ id: string } & DriverState)[]
  battles: Battle[]
  selectedIds: string[]
  onSelectDriver: (id: string) => void
  timed?: boolean
  loading?: boolean
}
export const TimingTower = memo(function TimingTower({
  lang = 'en',
  rows,
  battles,
  selectedIds,
  onSelectDriver,
  timed = false,
  loading,
}: Props) {
  const ru = lang === 'ru'
  const [ahead, setAhead] = useState(false)
  const [extra, setExtra] = useState(false)
  const previous = useRef(new Map<string, number | null>())
  const tower = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const changed = rows.filter(
      (row) => previous.current.has(row.id) && previous.current.get(row.id) !== row.position,
    )
    if (changed.length && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const buttons = tower.current?.querySelectorAll('.trow')
      for (const row of changed)
        buttons?.[rows.indexOf(row)]?.animate(
          [{ backgroundColor: 'var(--pick)' }, { backgroundColor: 'transparent' }],
          { duration: 1200 },
        )
    }
    previous.current = new Map(rows.map((row) => [row.id, row.position]))
  }, [rows])
  const fastest = Math.min(...rows.map((r) => r.best_lap_ms || Infinity))
  const fighting = new Set(battles.flatMap((b) => battlePair(b) ?? []))
  const title = timed
    ? ru
      ? 'К лучшему'
      : 'To best'
    : ahead
      ? ru
        ? 'Интервал'
        : 'Interval'
      : ru
        ? 'До лидера'
        : 'To leader'
  return (
    <section className={'col-timing' + (timed ? ' timed' : '') + (extra ? ' expanded' : '')}>
      <header className="bar">
        <strong>{ru ? 'Позиции' : 'Positions'}</strong>
        {!timed && (
          <select
            aria-label={ru ? 'Отставание' : 'Gap'}
            value={+ahead}
            onChange={(e) => setAhead(e.target.value === '1')}
          >
            <option value="0">{ru ? 'До лидера' : 'To leader'}</option>
            <option value="1">{ru ? 'До впереди идущего' : 'To car ahead'}</option>
          </select>
        )}
        <button aria-pressed={extra} onClick={() => setExtra(!extra)}>
          {extra ? (ru ? 'Свернуть' : 'Less') : ru ? 'Детали' : 'Details'}
        </button>
      </header>
      <div ref={tower} className="tower-list">
        <div className="trow-hdr">
          <span>P</span>
          <span>{ru ? 'Пилот' : 'Driver'}</span>
          <span>{ru ? 'Шина' : 'Tyre'}</span>
          <span>{timed ? (ru ? 'Лучший' : 'Best') : ru ? 'Круги' : 'Age'}</span>
          <span>
            {title}, {ru ? 'с' : 's'}
          </span>
        </div>
        {!rows.length && (
          <p>{loading ? (ru ? 'Загрузка…' : 'Loading…') : ru ? 'Ждём хронометраж' : 'Waiting for timing'}</p>
        )}
        {rows.map((r, i) => {
          const slot = selectedIds.indexOf(r.id)
          const delta = r.position != null && r.grid_position != null ? r.grid_position - r.position : null
          const diff = timed
            ? r.best_lap_ms
              ? (r.best_lap_ms - fastest) / 1000
              : null
            : ahead
              ? r.interval_s
              : r.gap_s
          const reference = rows[ahead ? Math.max(i - 1, 0) : 0]
          const laps =
            reference.progress != null && r.progress != null
              ? Math.floor(reference.progress - r.progress)
              : Math.max(0, reference.laps_completed - r.laps_completed - 1)
          const estimate = !timed && (ahead ? r.estimated_interval : r.estimated_gap)
          const value =
            timed && diff != null
              ? '+' + diff.toFixed(3)
              : r.retired
                ? (ru ? 'Сход' : 'Out') + (r.retirement_inferred ? '?' : '')
                : r.stopped
                  ? ru
                    ? 'Стоит'
                    : 'Stopped'
                  : !timed && laps >= 1
                    ? '+' + laps + (ru ? ' кр.' : ' L')
                    : diff != null
                      ? (estimate ? '≈' : diff >= 0 ? '+' : '') + diff.toFixed(estimate ? 2 : 3)
                      : '—'
          const tyre = r.tyre_compound?.[0] ?? '–'
          return (
            <button
              key={r.id}
              className="trow"
              aria-pressed={slot >= 0}
              aria-label={
                r.id +
                ', ' +
                (ru ? 'позиция ' : 'position ') +
                (r.position ?? (ru ? 'неизвестна' : 'unknown')) +
                ', ' +
                title +
                ' ' +
                value
              }
              onClick={() => onSelectDriver(r.id)}
            >
              <span>{r.position ?? '—'}</span>
              <b style={{ borderColor: teamColor(r.id) }}>
                {r.id} {slot >= 0 ? <em>{slot ? 'B' : 'A'}</em> : fighting.has(r.id) ? '↕' : ''}
              </b>
              <span className={'ty ' + tyre}>{tyre}</span>
              <span className={timed && r.best_lap_ms === fastest ? 'fastest' : ''}>
                {timed ? formatLapTime(r.best_lap_ms) : (r.tyre_age_laps ?? '—')}
              </span>
              <span title={estimate ? (ru ? 'Оценка по телеметрии' : 'Estimated from telemetry') : undefined}>
                {value}
              </span>
              {extra && (
                <small>
                  {ru ? 'Последний' : 'Last'} {formatLapTime(r.last_lap_ms)} · {ru ? 'Питы' : 'Pits'}{' '}
                  {r.pit_count ?? '—'} · Δ {delta == null ? '—' : (delta > 0 ? '+' : '') + delta}
                  {timed ? ' · ' + (ru ? 'Шины' : 'Age') + ' ' + (r.tyre_age_laps ?? '—') : ''}
                </small>
              )}
            </button>
          )
        })}
      </div>
    </section>
  )
})

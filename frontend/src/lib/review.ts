import type { DriverState, FeedItem, Timeline } from '../api/types'

export function isRace(id: string) {
  return /(?:^|_)(race|r|sprint)$/i.test(id)
}
export function entryTime(t: Timeline, explicit?: number | null, saved?: number | null) {
  for (const time of [explicit, saved, isRace(t.session_id) ? t.lights_out_ms : null]) {
    if (time != null && Number.isSafeInteger(time) && time >= t.start_ms && time <= t.end_ms) return time
  }
  return t.start_ms
}

export function readProgress(id?: string) {
  try {
    const value = JSON.parse(localStorage.getItem('racelens_progress' + (id ? ':' + id : '')) || 'null')
    if (typeof value?.id === 'string' && Number.isSafeInteger(value.at) && Number.isSafeInteger(value.lap))
      return value as { id: string; at: number; lap: number }
  } catch {
    /* Storage can be disabled. */
  }
  return null
}

export function eventDrivers(item: FeedItem) {
  const pass = /^pass:[^:]+:\d+:([A-Z0-9]+):([A-Z0-9]+):/.exec(item.id)
  return pass ? pass.slice(1) : item.driver_id ? [item.driver_id] : []
}
export function episode(at: number, start: number, returnTo: number) {
  return { seek: Math.max(start, at - 8000), returnTo }
}
// Race order and timing arrive separately. An inverted gap still refers to the previous order.
export function staleGap(a?: DriverState, b?: DriverState) {
  return (
    !a?.retired &&
    !b?.retired &&
    a?.rank != null &&
    b?.rank != null &&
    a.gap_s != null &&
    b.gap_s != null &&
    (a.rank - b.rank) * (a.gap_s - b.gap_s) < 0
  )
}

export function gap(a?: DriverState, b?: DriverState) {
  if (!a || !b || a.retired || b.retired || staleGap(a, b)) return null
  if (a.rank != null && b.rank === a.rank + 1 && b.interval_s != null) return b.interval_s
  if (b.rank != null && a.rank === b.rank + 1 && a.interval_s != null) return -a.interval_s
  return a.gap_s != null && b.gap_s != null ? b.gap_s - a.gap_s : null
}

export function timingOrder(drivers: Record<string, DriverState>, classification: string[], timed: boolean) {
  if (!timed) return classification
  return Object.keys(drivers).sort(
    (a, b) =>
      (drivers[a].best_lap_ms ?? Infinity) - (drivers[b].best_lap_ms ?? Infinity) || a.localeCompare(b),
  )
}

// Elapsed time since the car in front crossed the chaser's last observed
// distance. Only a continuous, strictly forward history is usable.
export function crossingTime(ahead: (number | null)[], behind: number | null, index: number, tick: number) {
  if (behind == null || index < 1 || !Number.isFinite(behind) || !(tick > 0)) return null
  let next = ahead[index]
  if (next == null || next <= behind || next - behind > 0.5) return null
  for (let i = index - 1; i >= 0 && i >= index - 30000 / tick; i--) {
    const previous = ahead[i]
    if (previous == null || next <= previous || next - previous > 0.12) return null
    if (previous <= behind) return ((index - i - (behind - previous) / (next - previous)) * tick) / 1000
    next = previous
  }
  return null
}

export function reconcileTiming(
  frame: import('../api/types').RaceState,
  data: import('./liveGaps').PositionsData | null,
) {
  const { classification: order, drivers } = frame
  const index = data ? Math.floor((frame.at_ms - data.start_ms) / data.tick_ms) : -1
  const estimate = (front: string, id: string) => {
    const history = data?.progress?.[front]
    const point = data?.progress?.[id]?.[index]
    return history && data ? crossingTime(history, point ?? null, index, data.tick_ms) : null
  }
  let copy: typeof drivers | undefined
  for (let i = 1; i < order.length; i++) {
    const front = order[i - 1],
      id = order[i]
    if (!staleGap(drivers[front], drivers[id])) continue
    copy ??= { ...drivers }
    // Both cars and the one behind them may now have a different reference.
    for (let j = i - 1; j <= i + 1 && j < order.length; j++) {
      const key = order[j],
        row = drivers[key]
      if (!row || row.retired) continue
      const interval = j ? estimate(order[j - 1], key) : null
      const delta = j === 0 ? 0 : estimate(order[0], key)
      copy[key] = {
        ...row,
        interval_s: interval,
        estimated_interval: interval != null,
        ...(j <= i ? { gap_s: delta, estimated_gap: j !== 0 && delta != null } : {}),
      }
    }
  }
  return copy ? { ...frame, drivers: copy } : frame
}

export function estimatedPair(a?: DriverState, b?: DriverState) {
  if (!a || !b) return false
  if (a.rank != null && b.rank === a.rank + 1 && b.interval_s != null) return !!b.estimated_interval
  if (b.rank != null && a.rank === b.rank + 1 && a.interval_s != null) return !!a.estimated_interval
  return !!(a.estimated_gap || b.estimated_gap)
}

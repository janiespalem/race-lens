import type { PositionsData } from './liveGaps'

/** Interpolate a real position from positions data at atMs.
 * Returns null if no data or null frame. */
export function interpolateRealPos(
  posData: PositionsData,
  driver: string,
  atMs: number,
): [number, number] | null {
  const frames = posData.drivers[driver]
  if (!frames || frames.length === 0) return null
  const tick = posData.tick_ms
  const start = posData.start_ms
  const relMs = atMs - start
  if (relMs < 0) return null
  const fi = relMs / tick
  const i0 = Math.floor(fi)
  if (i0 >= frames.length) return null
  const point = frames[i0]
  if (point === null) return null

  const next = frames[i0 + 1]
  if (!next) return point
  // Bound the tangents per axis so a stationary or reversing trace cannot overshoot.
  const blend = (axis: 0 | 1) => {
    const a = point[axis],
      b = next[axis],
      delta = b - a
    if (!delta) return a
    const left = a - (frames[i0 - 1]?.[axis] ?? a - delta)
    const right = (frames[i0 + 2]?.[axis] ?? b + delta) - b
    const slope = (d: number) => (d * delta > 0 ? (2 * delta * d) / (delta + d) : 0)
    const t = fi - i0
    return a + t * t * (3 - 2 * t) * delta + t * (1 - t) * ((1 - t) * slope(left) - t * slope(right))
  }
  return [blend(0), blend(1)]
}

export type TrackPoint = [number, number]

const MAX_PROGRESS_PER_TICK = 0.12

export function hasFinishedRace(
  lapsCompleted: number | undefined,
  totalLaps: number | null | undefined,
): boolean {
  return totalLaps != null && totalLaps > 0 && (lapsCompleted ?? 0) >= totalLaps
}

export function lastKnownFrame(frames: (number | null)[]): number | null {
  for (let index = frames.length - 1; index >= 0; index -= 1) {
    if (frames[index] !== null) return index
  }
  return null
}

function validStep(before: number, after: number): boolean {
  return after >= before && after - before <= MAX_PROGRESS_PER_TICK
}

function monotoneSlope(left: number, right: number): number {
  if (left <= 0 || right <= 0) return 0
  return Math.min((2 * left * right) / (left + right), 1.25 * Math.min(left, right))
}

function interpolateProgress(frames: (number | null)[], frameIndex: number): number | null {
  if (frameIndex < 0 || frames.length === 0) return null
  const before = Math.floor(frameIndex)
  if (before >= frames.length) return null
  const current = frames[before]
  if (current === null) return null
  const previous = frames[before - 1]
  if (previous !== undefined && previous !== null && !validStep(previous, current)) return null
  const next = frames[before + 1]
  if (next === undefined || next === null) return current
  if (!validStep(current, next)) return null

  const p1 = current
  const p2 = next
  const delta = p2 - p1
  const p0 = previous ?? null
  const p3 = frames[before + 2] ?? null
  const leftDelta = p0 !== null && validStep(p0, p1) ? p1 - p0 : delta
  const rightDelta = p3 !== null && validStep(p2, p3) ? p3 - p2 : delta
  const m1 = monotoneSlope(leftDelta, delta)
  const m2 = monotoneSlope(delta, rightDelta)
  const t = frameIndex - before
  // Quintic Hermite with zero acceleration at each sample. Limiting both tangents
  // to 5/4 of the step keeps the six Bézier control points in travel order.
  const u = 1 - t
  return p1 + delta * t ** 3 * (10 - 15 * t + 6 * t * t)
    + m1 * t * u ** 3 * (1 + 3 * t) - m2 * u * t ** 3 * (1 + 3 * u)
}

export function progressPathPosition(
  frames: (number | null)[],
  path: TrackPoint[],
  frameIndex: number,
): TrackPoint | null {
  const progress = interpolateProgress(frames, frameIndex)
  if (progress === null || path.length === 0) return null
  const pathIndex = (((progress % 1) + 1) % 1) * path.length
  const before = Math.floor(pathIndex) % path.length
  const after = (before + 1) % path.length
  const ratio = pathIndex - Math.floor(pathIndex)
  return [
    path[before][0] + (path[after][0] - path[before][0]) * ratio,
    path[before][1] + (path[after][1] - path[before][1]) * ratio,
  ]
}

export function resolveTrackPosition(
  progressPosition: TrackPoint | null,
  xyPosition: TrackPoint | null,
): TrackPoint | null {
  return progressPosition ?? xyPosition
}

/** Timing-sector boundaries share the exact progress path used by the cars. */
export function sectorBoundaryMarkers(
  path: TrackPoint[] | undefined,
  boundaries: { sector: number; progress: number }[] | undefined,
): { sector: number; position: TrackPoint }[] {
  if (!path || path.length < 2 || !Array.isArray(boundaries) || boundaries.length !== 2) return []
  const [first, second] = boundaries
  if (
    first?.sector !== 1 ||
    second?.sector !== 2 ||
    !Number.isFinite(first.progress) ||
    !Number.isFinite(second.progress) ||
    !(0 < first.progress && first.progress < second.progress && second.progress < 1)
  )
    return []
  return [...boundaries, { sector: 3, progress: 0 }].flatMap(({ sector, progress }) => {
    const position = progressPathPosition([progress], path, 0)
    return position?.every(Number.isFinite) ? [{ sector, position }] : []
  })
}

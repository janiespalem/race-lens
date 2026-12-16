import { DEFAULT_LAP_MS } from './liveGaps'

export function median(values: number[]): number {
  if (values.length === 0) return DEFAULT_LAP_MS
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid]
}

export function buildPathD(points: [number, number][]): string {
  if (points.length === 0) return ''
  const [x0, y0] = points[0]
  const rest = points
    .slice(1)
    .map(([x, y]) => `L ${x} ${y}`)
    .join(' ')
  return `M ${x0} ${y0} ${rest} Z`
}

/** Endpoints of the perpendicular start/finish line at points[0], or null. */
export function startFinishLine(
  points: [number, number][],
  halfLen = 10,
): { x1: number; y1: number; x2: number; y2: number } | null {
  if (points.length < 2) return null
  const [x0, y0] = points[0]
  const [x1, y1] = points[1]
  const dx = x1 - x0
  const dy = y1 - y0
  const len = Math.sqrt(dx * dx + dy * dy) || 1
  const px = -dy / len
  const py = dx / len
  return {
    x1: x0 + px * halfLen,
    y1: y0 + py * halfLen,
    x2: x0 - px * halfLen,
    y2: y0 - py * halfLen,
  }
}

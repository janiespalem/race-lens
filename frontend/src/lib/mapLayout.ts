import type { TrackData } from '../api/client'
import { sectorBoundaryMarkers, type TrackPoint } from './trackInterpolation'
import { buildPathD, startFinishLine } from './trackGeometry'

export type Box = { x: number; y: number; w: number; h: number }
export function overlaps(box: Box, other: Box) {
  return (
    Math.abs(box.x - other.x) < (box.w + other.w) / 2 && Math.abs(box.y - other.y) < (box.h + other.h) / 2
  )
}

export function mapLayout(track: TrackData | null, width: number, height: number) {
  const points = track?.points ?? []
  const xs = points.map((p) => p[0]),
    ys = points.map((p) => p[1])
  const minX = Math.min(...xs),
    minY = Math.min(...ys)
  const dx = Math.max(...xs) - minX,
    dy = Math.max(...ys) - minY
  const rotate = height > width !== dy > dx
  const w = rotate ? dy : dx,
    h = rotate ? dx : dy
  const pad = height < 190 ? 16 : width < 450 ? 24 : 36
  const scale = Math.max(0.01, Math.min((width - 2 * pad) / w, (height - 2 * pad) / h))
  const project = ([x, y]: TrackPoint): TrackPoint => {
    if (!points.length) return [0, 0]
    return [
      (width - w * scale) / 2 + (rotate ? dy - y + minY : x - minX) * scale,
      (height - h * scale) / 2 + (rotate ? x - minX : y - minY) * scale,
    ]
  }
  const line = points.map(project)
  const marks: (Box & { text: string; kind: string })[] = []
  const sectors = sectorBoundaryMarkers(track?.progress_points, track?.sector_boundaries)
  const start = (track?.progress_points?.length ? track.progress_points : points).slice(0, 2).map(project)
  const flag = startFinishLine(start, 8)
  const obstacles: Box[] = []
  // Include the space between samples, even on long, sparsely sampled straights.
  for (let i = 0; i < line.length; i++) {
    const [x, y] = line[i],
      [u, v] = line[(i + 1) % line.length]
    const n = Math.max(1, Math.ceil(Math.hypot(u - x, v - y) / 4))
    for (let j = 0; j < n; j++)
      obstacles.push({ x: x + ((u - x) * j) / n, y: y + ((v - y) * j) / n, w: 12, h: 12 })
  }
  function mark([cx, cy]: TrackPoint, text: string, kind: string) {
    for (const r of [18, 23, 29, 34]) {
      for (let i = 0; i < 16; i++) {
        const angle = (i * Math.PI) / 8 - Math.PI / 2
        const rect = {
          x: cx + r * Math.cos(angle),
          y: cy + r * Math.sin(angle),
          w: 8 * text.length + 6,
          h: 17,
        }
        if (rect.x < rect.w / 2 || rect.x > width - rect.w / 2 || rect.y < 10 || rect.y > height - 10)
          continue
        if (marks.some((b) => overlaps(b, rect)) || obstacles.some((b) => overlaps(b, rect))) continue
        marks.push({ ...rect, text, kind })
        return
      }
    }
  }
  if (flag && height >= 155) mark(start[0], 'S/F', 'start')
  const pit = track?.pit_lane?.map(project) ?? []
  for (const [x, y] of pit) obstacles.push({ x, y, w: 10, h: 10 })
  if (pit.length && height > 240) mark(pit[Math.floor(pit.length / 2)], 'PIT', 'sector')
  const boundaries =
    track?.sector_points?.length === 2
      ? track.sector_points.map((position, i) => ({ sector: i + 1, position }))
      : sectors
  const splits = boundaries
    .filter((s) => s.sector !== 3)
    .map(({ sector, position }) => {
      const point = project(position)
      if (height >= 155) mark(point, 'S' + sector, 'sector')
      return point
    })
  if (height >= 220 && width >= 310)
    for (const c of track?.corners ?? []) mark(project([c.x, c.y]), String(c.number), 'turn')
  return {
    width,
    height,
    project,
    pit: pit.map((pt) => pt.join(',')).join(' '),
    path: buildPathD(line),
    flag,
    marks,
    obstacles,
    splits,
  }
}

export type MapLayout = ReturnType<typeof mapLayout>
export function codePosition(x: number, y: number, wide: boolean, occupied: Box[], layout: MapLayout) {
  let fallback: Box | null = null
  for (const [dx, dy] of [
    [0, -18],
    [0, 19],
    [32, 0],
    [-32, 0],
    [22, -21],
    [-22, 21],
    [22, 21],
    [-22, -21],
    [0, -36],
    [0, 36],
    [42, -20],
    [42, 20],
    [-42, -20],
    [-42, 20],
    [45, -40],
    [45, 40],
    [-45, -40],
    [-45, 40],
  ]) {
    const box = { x: x + dx, y: y + dy, w: wide ? 49 : 32, h: 17 }
    if (box.x < box.w / 2 || box.x > layout.width - box.w / 2 || box.y < 10 || box.y > layout.height - 10)
      continue
    if (occupied.some((b) => overlaps(b, box))) continue
    if (!layout.obstacles.some((b) => overlaps(b, box))) return box
    if (wide) fallback ??= box
  }
  return fallback
}

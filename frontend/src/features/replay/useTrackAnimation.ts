import { useLayoutEffect, useRef } from 'react'
import type { PositionsData } from '../../lib/liveGaps'
import { interpolateRealPos, progressPathPosition, resolveTrackPosition } from '../../lib/trackInterpolation'

import { codePosition, type MapLayout, type Box } from '../../lib/mapLayout'

type Args = {
  presented?: { current: number }
  layout: MapLayout
  atMs: number
  playing: boolean
  playbackSpeed: number
  positionsData: PositionsData | null
  progressPath?: [number, number][]
}

export function useTrackAnimation({
  presented,
  layout,
  atMs,
  playing,
  playbackSpeed,
  positionsData,
  progressPath,
}: Args) {
  const cars = useRef(new Map<string, { el: SVGGElement; label: SVGTextElement | null }>())
  const clock = useRef({ ms: atMs, anchor: 0, speed: 0, rate: 0, limit: atMs })
  const registerCar = (id: string) => (el: SVGGElement | null) => {
    if (el) cars.current.set(id, { el, label: el.querySelector('text') })
    else cars.current.delete(id)
  }
  useLayoutEffect(() => {
    const now = performance.now()
    const previous = clock.current
    const predicted = Math.min(previous.limit, previous.ms + (now - previous.anchor) * previous.rate)
    const tick = playbackSpeed === 1 ? 500 : playbackSpeed === 5 ? 1000 : 2000
    const offset = predicted - atMs
    // Ease small corrections over the next tick without rewinding a moving car.
    const ms =
      playing && previous.speed === playbackSpeed && Math.abs(offset) < tick * 0.25 ? predicted : atMs
    const speed = playing ? playbackSpeed : 0
    clock.current = { ms, speed, rate: (speed * (atMs + tick - ms)) / tick, anchor: now, limit: atMs + tick }
  }, [atMs, playing, playbackSpeed])
  useLayoutEffect(() => {
    if (!positionsData) return
    const data = positionsData
    let frame = 0
    const ordered = [...cars.current].sort(
      (a, b) => Number(b[1].el.dataset.priority) - Number(a[1].el.dataset.priority),
    )
    function paint(now: number) {
      const { anchor, ms, rate, limit } = clock.current
      const t = Math.min(limit, ms + Math.max(0, now - anchor) * rate)
      if (presented) presented.current = t
      const index = (t - data.start_ms) / data.tick_ms
      const occupied: Box[] = [...layout.marks]
      const codes = []
      for (const [id, { el, label }] of ordered) {
        const progress = data.progress?.[id]
        // The grid has distinct XY samples while progress is clamped to zero.
        const tracked =
          progress && progress[Math.floor(index)] !== 0 && progressPath
            ? progressPathPosition(progress, progressPath, index)
            : null
        const xy = resolveTrackPosition(tracked, tracked ? null : interpolateRealPos(data, id, t))
        if (xy) {
          const [x, y] = layout.project(xy)
          el.setAttribute('transform', `translate(${x.toFixed(2)},${y.toFixed(2)})`)
          occupied.push({ x, y, w: 14, h: 14 })
          if (label) codes.push({ x, y, label, wide: el.dataset.priority !== '0' })
        }
        if (!xy && label) label.setAttribute('visibility', 'hidden')
        const visibility = xy ? 'visible' : 'hidden'
        if (el.getAttribute('visibility') !== visibility) el.setAttribute('visibility', visibility)
      }
      for (const { x, y, label, wide } of codes) {
        const pos = codePosition(x, y, wide, occupied, layout)
        label.setAttribute('visibility', pos ? 'visible' : 'hidden')
        if (!pos) continue
        occupied.push(pos)
        label.setAttribute('transform', `translate(${(pos.x - x).toFixed(1)},${(pos.y - y).toFixed(1)})`)
      }
      if (playing && t < limit) frame = requestAnimationFrame(paint)
    }
    paint(performance.now())
    return () => cancelAnimationFrame(frame)
  })
  return { registerCar }
}

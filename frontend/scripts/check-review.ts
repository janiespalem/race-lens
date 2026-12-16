import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Timeline, FeedItem, DriverState } from '../src/api/types.ts'
import { entryTime, eventDrivers, episode, gap, timingOrder, crossingTime, reconcileTiming } from '../src/lib/review.ts'
import { progressPathPosition } from '../src/lib/trackInterpolation.ts'
import { category, eventRows, clusterMoments, pastMoments } from '../src/lib/raceEvents.ts'
import { lapAtTime } from '../src/lib/format.ts'

const timeline = {
  session_id: 'italian_2026_race',
  start_ms: 0,
  lights_out_ms: 180000,
  end_ms: 900000,
} as Timeline
test('a valid deep link including zero wins over resume, then lights out, then the recording start', () => {
  assert.equal(entryTime(timeline, 0, 320000), 0)
  assert.equal(entryTime(timeline, 900001, 320000), 320000)
  assert.equal(entryTime(timeline, NaN, -1), 180000)
  assert.equal(entryTime({ ...timeline, lights_out_ms: NaN }), 0)
  assert.equal(entryTime({ ...timeline, session_id: 'spa_2026_qualifying' }), 0)
  assert.equal(entryTime({ ...timeline, session_id: 'spa_2026_fp1', start_ms: 1200 }), 1200)
})
test('pass participants come from the event id even in a translated feed, with bounded lead-in and exact return', () => {
  const feed = { id: 'pass:ON_TRACK:3452299:HUL:OCO:11', driver_id: 'HUL' } as FeedItem
  assert.deepEqual(eventDrivers(feed), ['HUL', 'OCO'])
  assert.deepEqual(eventDrivers({ ...feed, id: 'other' }), ['HUL'])
  assert.deepEqual(episode(3452299, 0, 3500000), { seek: 3444299, returnTo: 3500000 })
  assert.equal(episode(3000, 1000, 3500000).seek, 1000)
})
test('signed gaps preserve zero and unknown values across swaps', () => {
  const a = { rank: 1, gap_s: 0 } as DriverState
  const b = { rank: 2, gap_s: null, interval_s: 0.083 } as DriverState
  assert.equal(gap(a, b), 0.083)
  assert.equal(gap(b, a), -0.083)
  assert.equal(gap(a, { ...b, interval_s: 0 }), 0)
  assert.equal(gap(a, { ...b, interval_s: null }), null)
  assert.equal(gap(a, { ...b, retired: true }), null)
  assert.equal(progressPathPosition([0.1], [[1, 2]], 2), null)
  assert.equal(progressPathPosition([0.1, null, 0.2], [[1, 2]], 1), null)
})
test('FP and Q can have drivers with a time but no official classification', () => {
  const drivers = {
    A: { best_lap_ms: null },
    B: { best_lap_ms: 90000 },
    C: { best_lap_ms: 80000 },
  } as Record<string, DriverState>
  assert.deepEqual(timingOrder(drivers, [], true), ['C', 'B', 'A'])
  assert.deepEqual(timingOrder(drivers, ['A', 'B', 'C'], false), ['A', 'B', 'C'])
})
test('a change of rank can precede the timing update for the new pair', () => {
  const a = { rank: 11, gap_s: 16.032, interval_s: 0.263 } as DriverState
  const b = { rank: 12, gap_s: 15.769, interval_s: 3.799 } as DriverState
  assert.equal(gap(a, b), null)
  assert.equal(gap(b, a), null)
  assert.equal(gap(a, { ...b, gap_s: 16.415, interval_s: 0.383 }), 0.383)
})

test('estimates use only observed past crossings and never extrapolate through a gap', () => {
  assert.equal(crossingTime([1, 1.02, 1.04, null], 1.03, 2, 1000), 0.5)
  assert.equal(crossingTime([1, null, 1.04], 1.03, 2, 1000), null)
  assert.equal(crossingTime([1, 1.02, 1.04], 1.03, 1, 1000), null)
  assert.equal(crossingTime([1, 1.4], 1.1, 1, 1000), null)
  const frame = {
    at_ms: 2000,
    classification: ['VER', 'HUL', 'OCO'],
    drivers: {
      VER: { rank: 1, gap_s: 0 },
      HUL: { rank: 2, gap_s: 16.032 },
      OCO: { rank: 3, gap_s: 15.769, interval_s: 3.799 },
    },
  } as unknown as import('../src/api/types.ts').RaceState
  const positions = {
    progress: { HUL: [1, 1.02, 1.04], OCO: [1, 1.01, 1.03] },
    start_ms: 0,
    tick_ms: 1000,
    drivers: {},
    session_id: 'race',
    viewbox: [600, 400] as [number, number],
  }
  const d = reconcileTiming(frame, positions).drivers
  assert.equal(d.OCO.estimated_interval, true)
  assert.equal(gap(d.HUL, d.OCO), 0.5)
  assert.equal(frame.drivers.OCO.interval_s, 3.799)
  assert.equal(reconcileTiming(frame, null).drivers.OCO.interval_s, null)
})

test('lap numbers survive sparse timing and exclude zero-time snapshot marks', () => {
  const race = { ...timeline, lap_marks: { 1: 180000, 3: 470000, 4: 560000 } }
  assert.equal(lapAtTime(race, 180000), 1)
  assert.equal(lapAtTime(race, 470000), 4)
  assert.equal(lapAtTime(race, 560000), 4)
})
test('repeat suppression preserves FIA text, red flags win close clusters, future events stay hidden', () => {
  const item = { kind: 'status', text: 'VIRTUAL SAFETY CAR DEPLOYED', at_ms: 500 } as FeedItem
  const repeated = { ...item, text: 'VIRTUAL  SAFETY CAR DEPLOYED', at_ms: 400 }
  const red = { ...item, text: 'RED FLAG', at_ms: 600 }
  const future = { ...item, text: 'SAFETY CAR', at_ms: 800 }
  assert.equal(category(item), 'vsc')
  assert.equal(category(future), 'sc')
  const rows = eventRows([item, repeated])
  assert.equal(rows[1].repeated, true)
  assert.equal(rows[1].item.text, repeated.text)
  const past = pastMoments([], [red, future, item], 700, 'en')
  assert.deepEqual(
    past.map((p) => p.ms),
    [500, 600],
  )
  assert.deepEqual(
    clusterMoments(past, 200).map((p) => p.kind),
    ['red'],
  )
})

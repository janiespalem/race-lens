import type { FeedItem, RaceMarker } from '../api/types'
import type { Lang } from '../features/replay/replayTypes'

export const categories = {
  red: ['Красный флаг', 'Red flag'],
  vsc: ['VSC', 'VSC'],
  sc: ['SC', 'SC'],
  crash: ['Авария', 'Crash'],
  penalty: ['Штраф', 'Penalty'],
  pit: ['Пит', 'Pit'],
  pass: ['Обгон', 'Pass'],
  incident: ['Инцидент', 'Incident'],
  flag: ['Флаг', 'Flag'],
  fast: ['Быстрый круг', 'Fastest lap'],
  radio: ['Радио', 'Radio'],
  finish: ['Финиш', 'Finish'],
  fia: ['FIA', 'FIA'],
  info: ['Инфо', 'Info'],
}
export type Category = keyof typeof categories
export function category(item: FeedItem): Category {
  const text = (item.kind.replaceAll('_', ' ') + ' ' + item.text).toUpperCase()
  if (item.audio_url) return 'radio'
  if (/RED FLAG|RACE SUSPENDED|КРАСН.{0,3} ФЛАГ/.test(text)) return 'red'
  if (/VIRTUAL SAFETY CAR|\bVSC\b|ВИРТУАЛЬН/.test(text)) return 'vsc'
  if (/SAFETY CAR|\bSC\b|МАШИНА БЕЗОПАСНОСТИ/.test(text)) return 'sc'
  if (/PENALTY|ШТРАФ/.test(text) && !/NO PENALTY|PENALTY (?:NOT|WILL BE) INVESTIGATED/.test(text))
    return 'penalty'
  if (/CRASH|COLLISION|ACCIDENT|АВАРИ|СТОЛКНОВЕНИ/.test(text)) return 'crash'
  if (item.tag === 'PIT' || item.kind === 'pit') return 'pit'
  if (item.tag === 'PASS') return 'pass'
  if (/INCIDENT|ИНЦИДЕНТ/.test(text)) return 'incident'
  if (item.tag === 'FLAG' || item.kind === 'status') return 'flag'
  if (item.tag === 'FASTEST' || item.kind === 'fastest_lap') return 'fast'
  if (item.tag === 'FINISH') return 'finish'
  return item.tag === 'STEWARDS' ? 'fia' : 'info'
}
const weight: Record<Category, number> = {
  red: 5,
  crash: 5,
  sc: 4,
  vsc: 4,
  penalty: 4,
  finish: 4,
  pass: 3,
  pit: 3,
  incident: 2,
  flag: 2,
  radio: 2,
  fast: 1,
  fia: 1,
  info: 0,
}
export function eventRows(items: FeedItem[]) {
  const seen = new Set<string>()
  return items.map((item) => {
    const kind = category(item)
    const key = item.text.trim().replace(/\s+/g, ' ').toUpperCase()
    const repeated = seen.has(key)
    seen.add(key)
    return { item, kind, repeated, priority: weight[kind] }
  })
}
export type Moment = { ms: number; kind: Category; text: string; drivers: string[] }
const markerKind: Record<RaceMarker['kind'], Category> = {
  RED_FLAG: 'red',
  SAFETY_CAR: 'sc',
  VSC: 'vsc',
  GREEN: 'flag',
  INCIDENT: 'incident',
  CRASH: 'crash',
  PENALTY: 'penalty',
  LEAD_CHANGE: 'pass',
  PODIUM_CHANGE: 'pass',
  FASTEST_LAP: 'fast',
  OFF_TRACK: 'incident',
  OVERTAKE: 'pass',
  UNDERCUT: 'pit',
}
export function pastMoments(markers: RaceMarker[], feed: FeedItem[], atMs: number, lang: Lang) {
  const moments: Moment[] = markers
    .filter((m) => m.at_ms > 0 && m.at_ms <= atMs)
    .map((m) => ({
      ms: m.at_ms,
      kind: markerKind[m.kind],
      text: lang === 'ru' ? m.text_ru : m.text_en,
      drivers: m.driver_ids,
    }))
  for (const item of feed) {
    const kind = category(item)
    if (
      item.at_ms > 0 &&
      item.at_ms <= atMs &&
      ['pit', 'crash', 'penalty', 'red', 'vsc', 'sc'].includes(kind) &&
      !moments.some((m) => m.ms === item.at_ms && m.kind === kind)
    ) {
      moments.push({ ms: item.at_ms, kind, text: item.text, drivers: item.driver_id ? [item.driver_id] : [] })
    }
  }
  return moments.sort((a, b) => a.ms - b.ms)
}
export function clusterMoments(moments: Moment[], spacing: number) {
  const result: Moment[] = []
  for (const m of moments) {
    const last = result.at(-1)
    if (!last || m.ms - last.ms >= spacing) result.push(m)
    else if (weight[m.kind] >= weight[last.kind]) result[result.length - 1] = m
  }
  return result
}

import React, { useEffect, useState } from 'react'
import type { FeedItem } from '../../api/types'
import { formatRaceTime } from '../../lib/format'
import { categories, eventRows, type Category } from '../../lib/raceEvents'
import { isDirectActivation } from './workspace'

type Lang = 'en' | 'ru'

function fmtFeedTime(ms: number, lang: Lang, clockOriginMs?: number): string {
  if (clockOriginMs === undefined) return formatRaceTime(ms)
  return ms < clockOriginMs ? (lang === 'ru' ? 'ПРОГРЕВ' : 'FORMATION') : formatRaceTime(ms - clockOriginMs)
}

// One shared <audio> element: only ever one team-radio clip plays at a time.
const radioAudio = typeof Audio !== 'undefined' ? new Audio() : null

const FeedRow = React.memo(function FeedRow({
  item,
  lang,
  kind,
  repeated,
  priority,
  playingUrl,
  onToggleRadio,
  onActivate,
  clockOriginMs,
}: {
  item: FeedItem
  lang: Lang
  kind: Category
  repeated: boolean
  priority: number
  playingUrl: string | null
  onToggleRadio: (url: string) => void
  onActivate?: (item: FeedItem) => void
  clockOriginMs?: number
}) {
  const isPlaying = !!item.audio_url && item.audio_url === playingUrl
  return (
    <div className={`ev kind-${kind}${repeated ? ' repeated' : ''}`} data-level={priority}>
      {onActivate && (
        <button
          type="button"
          className="ev-row-action"
          aria-label={lang === 'ru' ? `Открыть событие: ${item.text}` : `Open feed event: ${item.text}`}
          onClick={(event) => {
            if (isDirectActivation(event.currentTarget, event.target)) onActivate(item)
          }}
        />
      )}
      {item.lap !== null ? (
        <span className="ev-lap">
          {lang === 'ru' ? 'К' : 'L'}
          {item.lap}
        </span>
      ) : (
        <span className="ev-lap" />
      )}
      <span className="t">{fmtFeedTime(item.at_ms, lang, clockOriginMs)}</span>
      <span className="x">
        <span className={`ev-tag ev-tag-${kind}`}>{categories[kind][lang === 'ru' ? 0 : 1]}</span>
        {item.audio_url && (
          <button
            type="button"
            className={`ev-radio-btn${isPlaying ? ' playing' : ''}`}
            onClick={() => onToggleRadio(item.audio_url!)}
            aria-label={
              lang === 'ru'
                ? isPlaying
                  ? 'Остановить радио команды'
                  : 'Включить радио команды'
                : isPlaying
                  ? 'Stop team radio'
                  : 'Play team radio'
            }
            title={
              lang === 'ru'
                ? isPlaying
                  ? 'Остановить радио команды'
                  : 'Включить радио команды'
                : isPlaying
                  ? 'Stop team radio'
                  : 'Play team radio'
            }
          >
            {isPlaying ? '■' : '▶︎'}
          </button>
        )}
        {item.text}
        {item.transcript && (
          <span className="ev-transcript">
            <small>
              {lang === 'ru' ? 'АВТОРАСШИФРОВКА · ВОЗМОЖНЫ ОШИБКИ' : 'AUTO TRANSCRIPT · MAY BE INACCURATE'}
            </small>
            “{item.transcript.replace(/([.!?])\s+/g, '$1\n')}”
          </span>
        )}
      </span>
    </div>
  )
})

function itemKey(item: FeedItem): string {
  return item.id
}

export function RaceFeed({
  items,
  lang = 'en',
  loading = false,
  clockOriginMs,
  onActivate,
  isActionable,
}: {
  items: FeedItem[]
  lang?: Lang
  loading?: boolean
  clockOriginMs?: number
  onActivate?: (item: FeedItem) => void
  isActionable?: (item: FeedItem) => boolean
}) {
  const [filter, setFilter] = useState('all')
  const ru = lang === 'ru'
  const rows = eventRows(items).filter(({ kind, priority, repeated }) => {
    if (filter === 'major') return priority >= 3 && !repeated
    if (filter === 'control')
      return ['red', 'vsc', 'sc', 'flag', 'penalty', 'crash', 'incident', 'fia'].includes(kind)
    return filter === 'all' || filter === kind
  })
  const [failed, setFailed] = useState(false)
  const [playingUrl, setPlayingUrl] = useState<string | null>(null)

  // Stop-and-clear when the clip finishes on its own.
  useEffect(() => {
    if (!radioAudio) return
    const onEnded = () => setPlayingUrl(null)
    radioAudio.addEventListener('ended', onEnded)
    return () => {
      radioAudio.removeEventListener('ended', onEnded)
      radioAudio.pause()
      radioAudio.removeAttribute('src')
      radioAudio.load()
    }
  }, [])

  const handleToggleRadio = (url: string) => {
    if (!radioAudio) return
    if (playingUrl === url) {
      radioAudio.pause()
      setPlayingUrl(null)
      return
    }
    setFailed(false)
    radioAudio.src = url
    setPlayingUrl(null)
    void radioAudio
      .play()
      .then(() => {
        if (radioAudio.src === url) setPlayingUrl(url)
      })
      .catch(() => {
        if (radioAudio.src === url) {
          setPlayingUrl(null)
          setFailed(true)
        }
      })
  }

  return (
    <div className="ev-scroll">
      {(items.length > 0 || filter !== 'all') && (
        <div className="feed-filter">
          <select
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            aria-label={ru ? 'Фильтр событий' : 'Filter events'}
          >
            <option value="all">{ru ? 'Все события' : 'All events'}</option>
            <option value="major">{ru ? 'Главные' : 'Key events'}</option>
            <option value="control">{ru ? 'Дирекция и флаги' : 'Race control'}</option>
            <option value="pass">{ru ? 'Обгоны' : 'Overtakes'}</option>
            <option value="pit">{ru ? 'Пит-стопы' : 'Pit stops'}</option>
            <option value="fast">{ru ? 'Быстрые круги' : 'Fastest laps'}</option>
            <option value="radio">{ru ? 'Радио' : 'Radio'}</option>
          </select>
          <small>
            {rows.length} / {items.length}
          </small>
        </div>
      )}
      {failed && <p role="status">{lang === 'ru' ? 'Радио недоступно' : 'Radio unavailable'}</p>}
      <div className="ev-list">
        {rows.map(({ item, kind, repeated, priority }) => {
          const k = itemKey(item)
          return (
            <FeedRow
              key={k}
              item={item}
              lang={lang}
              kind={kind}
              priority={priority}
              repeated={repeated}
              playingUrl={playingUrl}
              onToggleRadio={handleToggleRadio}
              onActivate={onActivate && (isActionable?.(item) ?? true) ? onActivate : undefined}
              clockOriginMs={clockOriginMs}
            />
          )
        })}
        {rows.length === 0 && filter !== 'all' && (
          <button className="feed-clear" onClick={() => setFilter('all')}>
            {ru ? 'Нет совпадений · Сбросить' : 'No matches · Reset'}
          </button>
        )}
        {items.length === 0 && filter === 'all' && (
          <div className="ev">
            <span className="ev-lap" />
            <span className="t">—</span>
            <span className="x">
              {lang === 'ru'
                ? loading
                  ? 'Загрузка событий…'
                  : 'Событий пока нет'
                : loading
                  ? 'Loading events…'
                  : 'No events yet'}
            </span>
          </div>
        )}
      </div>
    </div>
  )
}

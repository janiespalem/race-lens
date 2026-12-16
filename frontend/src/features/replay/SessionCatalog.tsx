import { apiUrl } from '../../api/url'
import { readProgress } from '../../lib/review'
import { getTrack } from '../../api/client'
import { buildPathD } from '../../lib/trackGeometry'
import { useAsync } from './useAsync'
import { viewerError } from '../../lib/viewerError'
import type { Lang } from './replayTypes'
import { useEffect, useMemo, useRef, useState } from 'react'
import { getCatalog, getPreparation, prepareSession } from '../../api/client'
import type { CatalogResponse, CatalogSession, CatalogSessionType } from '../../api/types'
import { eventLabel, sessionLabel, sessionTypeLabel } from '../../lib/format'
import { recommendedReplay } from '../../lib/recommendedReplay'

type Props = {
  lang?: Lang
  onLang?: (lang: Lang) => void
  onLive?: () => void
  notice?: string | null
  open: boolean
  landing?: boolean
  initialSeason?: number
  readyReplayIds?: string[]
  onClose: () => void
  onOpenReplay: (sessionId: string) => void
}

const buttonText = (session: CatalogSession, lang: Lang) => {
  if (session.status === 'ready') return lang === 'ru' ? 'Смотреть' : 'Watch'
  if (session.status === 'queued') return lang === 'ru' ? 'В очереди' : 'Queued'
  if (session.status === 'processing') return lang === 'ru' ? 'Обработка' : 'Processing'
  if (session.status === 'failed') return lang === 'ru' ? 'Повторить' : 'Retry'
  return lang === 'ru' ? 'Подготовить' : 'Prepare'
}

const SESSION_TYPES: Array<'ALL' | CatalogSessionType> = [
  'ALL',
  'FP1',
  'FP2',
  'FP3',
  'SQ',
  'Sprint',
  'Q',
  'R',
]

export function SessionCatalog({
  lang = 'en',
  onLang,
  onLive,
  notice,
  open,
  landing = false,
  initialSeason,
  readyReplayIds = [],
  onClose,
  onOpenReplay,
}: Props) {
  const ru = lang === 'ru'
  const [availability, setAvailability] = useState<Record<string, boolean>>({})
  const [query, setQuery] = useState('')
  const [expanded, setExpanded] = useState<number | null>(null)
  const [retry, setRetry] = useState(0)
  const scroll = useRef(0)
  const list = useRef<HTMLDivElement>(null)
  const [season, setSeason] = useState(initialSeason ?? new Date().getUTCFullYear())
  const [sessionType, setSessionType] = useState<'ALL' | CatalogSessionType>('ALL')
  const [catalog, setCatalog] = useState<CatalogResponse | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const previousFocus = useRef<HTMLElement | null>(null)
  const panel = useRef<HTMLElement | null>(null)

  useEffect(() => {
    if (!open) return
    let cancelled = false
    if (catalog?.season !== season) setCatalog(null)
    setError(null)
    getCatalog(season)
      .then((value) => {
        if (!cancelled) setCatalog(value)
      })
      .catch((reason: unknown) => {
        if (!cancelled) setError(reason instanceof Error ? reason.message : 'Could not load race catalog')
      })
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, season, retry])

  useEffect(() => {
    if (!open) return
    previousFocus.current = document.activeElement as HTMLElement | null
    panel.current?.querySelector<HTMLElement>('.settings-close')?.focus()
    const handleKey = (event: KeyboardEvent) => {
      if (!landing && event.key === 'Escape') onClose()
      if (event.key !== 'Tab' || !panel.current) return
      const focusable = Array.from(
        panel.current.querySelectorAll<HTMLElement>(
          'input, button:not(:disabled), select:not(:disabled), [href], [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((el) => el.offsetWidth > 0)
      if (focusable.length === 0) return
      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      if (
        event.shiftKey &&
        (document.activeElement === first || !panel.current.contains(document.activeElement))
      ) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }
    window.addEventListener('keydown', handleKey)
    return () => {
      window.removeEventListener('keydown', handleKey)
      previousFocus.current?.focus()
    }
  }, [landing, open, onClose])

  const sessions = useMemo(() => catalog?.events.flatMap((event) => event.sessions) ?? [], [catalog])
  const events = useMemo(
    () =>
      catalog?.events.flatMap((event) => {
        if (
          ![event.name, eventLabel(event.name, 'ru')]
            .join(' ')
            .toLowerCase()
            .includes(query.trim().toLowerCase())
        )
          return []
        const matching =
          sessionType === 'ALL'
            ? event.sessions
            : event.sessions.filter((session) => session.type === sessionType)
        return matching.length ? [{ ...event, sessions: matching }] : []
      }) ?? [],
    [catalog, sessionType, query],
  )
  useEffect(() => {
    if (!open) return
    const abort = new AbortController()
    async function check() {
      for (const item of sessions) {
        const id = item.replay_session_id
        if (!id || abort.signal.aborted) continue
        try {
          // The catalog has no telemetry flag. Request only the first byte.
          const response = await fetch(apiUrl('/api/sessions/' + encodeURIComponent(id) + '/positions'), {
            headers: { Range: 'bytes=0-0' },
            signal: abort.signal,
          })
          if (response.ok || response.status === 404)
            setAvailability((old) => ({ ...old, [id]: response.ok }))
          await response.body?.cancel()
        } catch {
          if (abort.signal.aborted) return
        }
      }
    }
    void check()
    return () => abort.abort()
  }, [open, sessions])
  const progress = open ? readProgress() : null
  const resume = progress && readyReplayIds.includes(progress.id) ? progress : null
  const recommended = resume?.id ?? recommendedReplay(readyReplayIds)
  const track = useAsync(() => getTrack(recommended!), [recommended], Boolean(open && recommended))
  useEffect(() => {
    if (open && catalog && list.current) list.current.scrollTop = scroll.current
  }, [open, catalog])
  function reset() {
    scroll.current = 0
    setExpanded(null)
    if (list.current) list.current.scrollTop = 0
  }

  useEffect(() => {
    const active = sessions.filter(
      (session) => session.status === 'queued' || session.status === 'processing',
    )
    if (!open || active.length === 0) return
    const timer = window.setInterval(async () => {
      const updates = await Promise.allSettled(active.map((session) => getPreparation(session.session_id)))
      setCatalog((current) => {
        if (!current) return current
        const byId = new Map(
          updates.flatMap((update) =>
            update.status === 'fulfilled' ? [[update.value.session_id, update.value] as const] : [],
          ),
        )
        return {
          ...current,
          events: current.events.map((event) => ({
            ...event,
            sessions: event.sessions.map((session) => {
              const update = byId.get(session.session_id)
              return update
                ? {
                    ...session,
                    status: update.status,
                    replay_session_id: update.replay_session_id,
                  }
                : session
            }),
          })),
        }
      })
    }, 5000)
    return () => window.clearInterval(timer)
  }, [open, sessions])

  if (!open) return null

  const choose = async (session: CatalogSession) => {
    if (session.replay_session_id) {
      onOpenReplay(session.replay_session_id)
      onClose()
      return
    }
    if (!catalog?.preparation_enabled) {
      setError(
        'This public demo cannot build new archives yet. Run the recorder locally or enable worker storage.',
      )
      return
    }
    setBusy(session.session_id)
    setError(null)
    try {
      const job = await prepareSession(session.session_id)
      setCatalog(
        (current) =>
          current && {
            ...current,
            events: current.events.map((event) => ({
              ...event,
              sessions: event.sessions.map((item) =>
                item.session_id === session.session_id
                  ? { ...item, status: job.status, replay_session_id: job.replay_session_id }
                  : item,
              ),
            })),
          },
      )
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not queue this session')
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="settings-overlay open catalog-overlay">
      <section
        ref={panel}
        className="catalog-panel"
        role={landing ? 'main' : 'dialog'}
        aria-modal={!landing || undefined}
        aria-label={ru ? 'Архив гонок' : 'Race archive'}
      >
        <header className="catalog-header">
          <strong>
            <i className="brand" />
            Race Lens
          </strong>
          <button disabled={!onLive} onClick={onLive}>
            {onLive ? 'Live ↗︎' : ru ? 'Нет эфира' : 'Live offline'}
          </button>
          <button onClick={() => onLang?.(ru ? 'en' : 'ru')}>{ru ? 'EN' : 'RU'}</button>
          {!landing && (
            <button className="settings-close" onClick={onClose} aria-label={ru ? 'Закрыть' : 'Close'}>
              ×
            </button>
          )}
        </header>
        {notice && (
          <p>
            {notice} ·{' '}
            {ru ? 'Повтор недоступен. Выберите другую сессию.' : 'Replay unavailable. Pick another session.'}
          </p>
        )}
        {recommended && (
          <button className="catalog-recommended" onClick={() => onOpenReplay(recommended)}>
            {track.data && (
              <svg viewBox={'0 0 ' + track.data.viewbox.join(' ')}>
                <path
                  d={buildPathD(track.data.points)}
                  stroke="currentColor"
                  strokeWidth="14"
                  fill="none"
                  strokeLinejoin="round"
                />
              </svg>
            )}
            <span>
              <small>
                {resume
                  ? (ru ? 'Продолжить · Круг ' : 'Continue · Lap ') + resume.lap
                  : ru
                    ? 'Демогонка'
                    : 'Demo race'}
              </small>
              <strong>{sessionLabel(recommended, lang)}</strong>
            </span>
            <b>
              <svg width="20" height="20" viewBox="0 0 20 20">
                <path d="M5 2l12 8-12 8z" fill="currentColor" />
              </svg>
            </b>
          </button>
        )}
        <div className="catalog-toolbar">
          <h1>{ru ? 'Архив' : 'Archive'}</h1>
          <select
            id="catalog-season"
            aria-label={ru ? 'Сезон' : 'Season'}
            value={season}
            onChange={(e) => {
              reset()
              setSeason(Number(e.target.value))
            }}
          >
            {(catalog?.seasons ?? [season]).map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
          <input
            type="search"
            aria-label={ru ? 'Этап' : 'Event'}
            placeholder={ru ? 'Найти этап' : 'Find an event'}
            value={query}
            onChange={(e) => {
              reset()
              setQuery(e.target.value)
            }}
          />
          <select
            id="catalog-session-type"
            aria-label={ru ? 'Тип сессии' : 'Session type'}
            value={sessionType}
            onChange={(e) => {
              reset()
              setSessionType(e.target.value as typeof sessionType)
            }}
          >
            {SESSION_TYPES.map((t) => (
              <option key={t} value={t}>
                {t === 'ALL' ? (ru ? 'Все сессии' : 'All sessions') : sessionTypeLabel(t, lang)}
              </option>
            ))}
          </select>
        </div>
        {error && (
          <p role="alert">
            {viewerError(error, lang)}{' '}
            <button onClick={() => setRetry(retry + 1)}>{ru ? 'Повторить' : 'Retry'}</button>
          </p>
        )}
        {!catalog && !error && <p role="status">{ru ? 'Загрузка календаря…' : 'Loading calendar…'}</p>}
        {catalog && !catalog.preparation_enabled && (
          <small className="availability">
            {ru
              ? 'Доступны готовые записи. Серые сессии не записаны, подготовка отключена.'
              : 'Ready replays only. Grey sessions have no recording and preparation is off.'}
          </small>
        )}
        <div
          className="catalog-list"
          ref={list}
          onScroll={(e) => {
            scroll.current = e.currentTarget.scrollTop
          }}
        >
          {events.map((event) => {
            const date = catalog?.events
              .find((e) => e.round === event.round)
              ?.sessions.slice(-1)[0]?.starts_at
            const name = (
              <>
                <time>
                  {date &&
                    new Date(date).toLocaleDateString(ru ? 'ru' : 'en-GB', {
                      day: '2-digit',
                      month: 'short',
                      timeZone: 'UTC',
                    })}
                </time>
                <b>{eventLabel(event.name, lang)}</b>
              </>
            )
            return (
              <article className="catalog-event" key={event.round}>
                <div className="event-name">{name}</div>
                <button
                  className="event-toggle"
                  aria-expanded={expanded === event.round}
                  onClick={() => setExpanded(expanded === event.round ? null : event.round)}
                >
                  {name}
                  <small>
                    {event.sessions
                      .filter((s) => s.replay_session_id)
                      .map((s) => s.type)
                      .join(' ')}
                  </small>{' '}
                  {expanded === event.round ? '−' : '+'}
                </button>
                <div className="catalog-sessions">
                  {event.sessions.map((session) => {
                    const unavailable =
                      !session.replay_session_id &&
                      !catalog?.preparation_enabled &&
                      session.status === 'prepare'
                    const only =
                      !!session.replay_session_id && availability[session.replay_session_id] === false
                    return (
                      <button
                        key={session.session_id}
                        className={'catalog-session is-' + session.status}
                        disabled={
                          unavailable ||
                          busy != null ||
                          ['queued', 'processing'].includes(session.status) ||
                          (!catalog?.preparation_enabled && session.status === 'failed')
                        }
                        onClick={() => void choose(session)}
                      >
                        <span>{session.type === 'R' ? (ru ? 'Гонка' : 'Race') : session.type}</span>
                        <small>
                          {unavailable
                            ? ru
                              ? 'Нет записи'
                              : 'Not recorded'
                            : busy === session.session_id
                              ? '…'
                              : only
                                ? ru
                                  ? 'Тайминг'
                                  : 'Timing only'
                                : session.status === 'failed'
                                  ? ru
                                    ? 'Сбой · Повтор'
                                    : 'Error · Retry'
                                  : buttonText(session, lang)}
                        </small>
                      </button>
                    )
                  })}
                </div>
              </article>
            )
          })}
          {catalog && !events.length && <p>{ru ? 'Сессий не найдено' : 'No matching sessions'}</p>}
        </div>
      </section>
    </div>
  )
}

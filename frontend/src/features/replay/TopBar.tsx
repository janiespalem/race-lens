import { useRef, useState, type ReactNode } from 'react'
import { eventLabel, sessionMeta, sessionTypeLabel } from '../../lib/format'
import type { Lang } from './replayTypes'
import type { DeskMode } from './workspace'
type Props = {
  sessionId: string | null
  sessionName?: string | null
  lap: number
  totalLaps: number | null
  lang: Lang
  mode: 'replay' | 'live'
  projection: boolean
  desk: DeskMode
  customEditing: boolean
  onDeskChange: (v: DeskMode) => void
  onEditCustom: () => void
  onProjection: (v: boolean) => void
  onSettingsOpen: () => void
  onCatalogOpen: () => void
  companion?: ReactNode
  status?: ReactNode
  onFormation?: () => void
  onReset?: () => void
  onCenter?: () => void
  center?: string
}
export function TopBar({
  sessionId,
  sessionName,
  lap,
  totalLaps,
  lang,
  mode,
  projection,
  desk,
  onDeskChange,
  onEditCustom,
  onProjection,
  onSettingsOpen,
  onCatalogOpen,
  companion,
  status,
  onFormation,
  onReset,
  onCenter,
  center,
}: Props) {
  const ru = lang === 'ru'
  const current = sessionId ? sessionMeta(sessionId) : null
  const [open, setOpen] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  function close() {
    setOpen(false)
    trigger.current?.focus()
  }
  return (
    <header className="top">
      <button className="catalog-open" onClick={onCatalogOpen} aria-label={ru ? 'Архив гонок' : 'Race archive'}>
        <i className="brand" />
        <b>Race Lens</b>
        <span>☰</span>
      </button>
      <div className="sess">
        {current ? (
          <>
            <strong>{eventLabel(current.event, lang)}</strong>{' '}
            <span>
              {current.year} · {sessionTypeLabel(current.type, lang)}
            </span>
          </>
        ) : mode === 'live' ? (
          <strong>
            {sessionName
              ?.split(' · ')
              .map((part) => (ru ? sessionTypeLabel(part, lang) : part))
              .join(' · ') ?? 'Live'}
          </strong>
        ) : null}
      </div>
      {lap > 0 && (
        <div className="lapbox">
          {ru ? 'Круг' : 'Lap'} <b>{lap}</b>
          {totalLaps ? ' / ' + totalLaps : ''}
        </div>
      )}
      {status}
      <div className="actions">
        {companion}
        <div
          className="layers"
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.stopPropagation()
              close()
            }
          }}
          onBlur={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false)
          }}
        >
          <button ref={trigger} aria-expanded={open} onClick={() => setOpen(!open)}>
            {ru ? 'Вид' : 'View'} ▾
          </button>
          {open && (
            <div className="layers-pop">
              <div className="desks">
                <button
                  aria-pressed={desk === 'classic'}
                  onClick={() => {
                    onDeskChange('classic')
                    close()
                  }}
                >
                  {ru ? 'Основная' : 'Classic'}
                </button>
                <button
                  aria-pressed={desk === 'custom'}
                  onClick={() => {
                    onDeskChange('custom')
                    close()
                  }}
                >
                  {ru ? 'Своя' : 'Custom'}
                </button>
                <button
                  onClick={() => {
                    onEditCustom()
                    close()
                  }}
                >
                  {ru ? 'Редактор виджетов' : 'Edit widgets'}
                </button>
              </div>
              {desk === 'classic' && (
                <button
                  onClick={() => {
                    onCenter?.()
                    close()
                  }}
                >
                  {center === 'track'
                    ? ru
                      ? 'Борьба вместо карты'
                      : 'Show battles'
                    : ru
                      ? 'Показать карту'
                      : 'Show track'}
                </button>
              )}
              <button aria-pressed={projection} onClick={() => onProjection(!projection)}>
                {ru ? 'Прогноз темпа' : 'Pace outlook'} {projection ? '✓' : '+'}
              </button>
              {onFormation && (
                <button
                  onClick={() => {
                    onFormation()
                    close()
                  }}
                >
                  {ru ? 'К началу прогрева' : 'Formation start'}
                </button>
              )}
              <button
                onClick={() => {
                  onReset?.()
                  close()
                }}
              >
                {ru ? 'Вернуть вид с картой' : 'Restore map view'}
              </button>
            </div>
          )}
        </div>
        <button
          className="settings-btn"
          onClick={onSettingsOpen}
          aria-label={ru ? 'Открыть настройки' : 'Open settings'}
        >
          <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6">
            <path d="M1 6h4m4 0h10M1 14h10m4 0h4" />
            <circle cx="7" cy="6" r="2" />
            <circle cx="13" cy="14" r="2" />
          </svg>
          <span>{ru ? 'Настройки' : 'Settings'}</span>
        </button>
      </div>
    </header>
  )
}

import { useEffect, useRef } from 'react'
import { DriverOfDayPanel } from './DriverOfDayPanel'
import { HighlightsPanel } from './HighlightsPanel'
import type { Lang, Level } from './replayTypes'

type Props = {
  open: boolean
  dark: boolean
  onDark: (value: boolean) => void
  onClose: () => void
  lang: Lang
  level: Level
  mode: 'replay' | 'live'
  liveAvailable: boolean
  liveNowAvailable: boolean
  onLang: (lang: Lang) => void
  onLevel: (level: Level) => void
  onModeChange: (mode: 'replay' | 'live') => void
  sessionId?: string | null
  onSeek?: (ms: number) => void
  sessionStatus?: string
  lap?: number
  totalLaps?: number | null
  atMs?: number
}

export function SettingsDrawer({
  dark,
  onDark,
  open,
  onClose,
  lang,
  level,
  mode,
  liveAvailable,
  liveNowAvailable,
  onLang,
  onLevel,
  onModeChange,
  sessionId,
  onSeek,
  sessionStatus,
  lap,
  totalLaps,
  atMs,
}: Props) {
  const closeRef = useRef<HTMLButtonElement>(null)
  const drawerRef = useRef<HTMLDivElement>(null)
  const previousFocus = useRef<HTMLElement | null>(null)

  useEffect(() => {
    if (!open) return
    previousFocus.current = document.activeElement as HTMLElement | null
    closeRef.current?.focus()
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
      if (event.key !== 'Tab' || !drawerRef.current) return
      const focusable = Array.from(
        drawerRef.current.querySelectorAll<HTMLElement>(
          'button:not(:disabled), select:not(:disabled), [href], [tabindex]:not([tabindex="-1"])',
        ),
      )
      if (focusable.length === 0) return
      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      if (event.shiftKey && document.activeElement === first) {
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
  }, [open, onClose])

  return (
    <div className={`settings-overlay${open ? ' open' : ''}`} aria-hidden={!open}>
      <div className="settings-backdrop" onClick={onClose} />
      <div
        ref={drawerRef}
        className="settings-drawer"
        role="dialog"
        aria-modal={open}
        aria-label={lang === 'ru' ? 'Настройки' : 'Settings'}
      >
        <div className="settings-drawer-hdr">
          <span>{lang === 'ru' ? 'Настройки' : 'Settings'}</span>
          <button
            ref={closeRef}
            type="button"
            className="settings-close"
            onClick={onClose}
            aria-label={lang === 'ru' ? 'Закрыть' : 'Close'}
          >
            &#215;
          </button>
        </div>

        <div className="settings-group">
          <div className="settings-group-label">{lang === 'ru' ? 'Режим' : 'Mode'}</div>
          <div className="tog-group">
            <button
              type="button"
              className={`tog${mode === 'replay' ? ' tog-on' : ''}`}
              onClick={() => {
                onModeChange('replay')
                onClose()
              }}
            >
              {lang === 'ru' ? 'Повтор' : 'Replay'}
            </button>
            <button
              type="button"
              className={`tog${mode === 'live' ? ' tog-on' : ''}`}
              disabled={!liveAvailable}
              onClick={() => {
                onModeChange('live')
                onClose()
              }}
            >
              {lang === 'ru'
                ? liveNowAvailable
                  ? 'СЕЙЧАС В ЭФИРЕ'
                  : 'Эфир'
                : liveNowAvailable
                  ? 'LIVE NOW'
                  : 'Live'}
            </button>
          </div>
        </div>

        <div className="settings-group">
          <div className="settings-group-label">{lang === 'ru' ? 'Язык' : 'Language'}</div>
          <div className="tog-group">
            <button type="button" className={`tog${lang === 'en' ? ' tog-on' : ''}`} onClick={() => onLang('en')}>
              EN
            </button>
            <button type="button" className={`tog${lang === 'ru' ? ' tog-on' : ''}`} onClick={() => onLang('ru')}>
              RU
            </button>
          </div>
        </div>

        <div className="settings-group">
          <div className="settings-group-label">{lang === 'ru' ? 'Уровень' : 'Level'}</div>
          <div className="tog-group">
            <button
              type="button"
              className={`tog${level === 'beginner' ? ' tog-on' : ''}`}
              onClick={() => onLevel('beginner')}
            >
              {lang === 'ru' ? 'Новичок' : 'Rookie'}
            </button>
            <button
              type="button"
              className={`tog${level === 'pro' ? ' tog-on' : ''}`}
              onClick={() => onLevel('pro')}
            >
              {lang === 'ru' ? 'Эксперт' : 'Pro'}
            </button>
          </div>
        </div>

        <button aria-pressed={dark} onClick={() => onDark(!dark)}>
          {lang === 'ru' ? 'Тёмная тема' : 'Dark mode'} {dark ? '✓' : ''}
        </button>
        {mode === 'replay' && sessionId && onSeek && (
          <div className="settings-group drawer-panels-group">
            <div className="settings-group-label">{lang === 'ru' ? 'МОМЕНТЫ И DOTD' : 'HIGHLIGHTS & DOTD'}</div>
            <div className="drawer-panels-inner">
              <HighlightsPanel
                sessionId={sessionId}
                lang={lang}
                untilMs={atMs}
                onSeek={(ms) => {
                  onSeek(ms)
                  onClose()
                }}
              />
              <DriverOfDayPanel
                sessionId={sessionId}
                lang={lang}
                sessionStatus={sessionStatus}
                lap={lap}
                totalLaps={totalLaps}
                atMs={atMs}
              />
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

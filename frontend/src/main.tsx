import { LapReview } from './features/replay/LapReview'
import { episode, eventDrivers, isRace, timingOrder, reconcileTiming } from './lib/review'
import { formatWeather, formatWeatherAge } from './lib/weather'
import { writePersisted } from './features/replay/replayTypes'
import { viewerError } from './lib/viewerError'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { getCapabilities, listSessions, liveStart, liveStatus, liveStop } from './api/client'
import type { LiveStatusResult } from './api/client'
import type { DataSource } from './api/dataSource'
import type { PocketTarget } from './api/pocket'
import { parsePocketLink, pocketBootstrap } from './api/pocket'
import { LiveLobby } from './features/replay/LiveLobby'
import { BattleIntelligence } from './features/replay/BattleIntelligence'
import { BroadcastOverlay } from './features/replay/BroadcastOverlay'
import { ForecastStrip } from './features/replay/ForecastStrip'
import { StintTimeline } from './features/replay/StintTimeline'
import { FocusPanel } from './features/replay/FocusPanel'
import { InsightPanel } from './features/replay/InsightPanel'
import { RaceFeed } from './features/replay/RaceFeed'
import { ReplayDeck } from './features/replay/ReplayDeck'
import { SessionCatalog } from './features/replay/SessionCatalog'
import { SettingsDrawer } from './features/replay/SettingsDrawer'
import { StatusStrip } from './features/replay/StatusStrip'
import { TimingTower } from './features/replay/TimingTower'
import { TopBar } from './features/replay/TopBar'
import { CompanionLink } from './features/replay/CompanionLink'
import { useVoiceAlerts } from './features/replay/useVoiceAlerts'
import { TrackMap } from './features/replay/TrackMap'
import { DriverOfDayPanel } from './features/replay/DriverOfDayPanel'
import { HighlightsPanel } from './features/replay/HighlightsPanel'
import { WorkspaceGrid } from './features/replay/WorkspaceGrid'
import {
  defaultWorkspace,
  readDeskPreferences,
  readMobileCenter,
  readWorkspaces,
  saveCustomWorkspace,
  toggleDriverFocus,
  updateWorkspaceWidget,
  workspaceAction,
  writeDeskPreference,
  writeMobileCenter,
  writeWorkspace,
} from './features/replay/workspace'
import type { DeskMode, MobileCenter, WorkspaceLayout } from './features/replay/workspace'
import { useReplay } from './features/replay/useReplay'
import { lapAtTime, lastRecordedLap, sessionLabel } from './lib/format'
import { focusDriverIds } from './lib/insightFocus'
import { liveLifecycle, livePresentation } from './lib/liveStatus'
import './style.css'
import './styles/dashboard.css'
import './styles/features.css'
import './styles/responsive.css'
import 'react-grid-layout/css/styles.css'
import 'react-resizable/css/styles.css'

type CenterTab = 'REVIEW' | 'STRATEGY' | 'PACE' | 'BATTLES'
type AppMode = 'replay' | 'live'
type MobTab = 'TIMING' | 'FEED' | 'INSIGHTS'
function useDesktopWorkspace() {
  const [desktop, setDesktop] = useState(() => window.matchMedia('(min-width: 1025px)').matches)
  useEffect(() => {
    const query = window.matchMedia('(min-width: 1025px)')
    const update = () => setDesktop(query.matches)
    query.addEventListener('change', update)
    return () => query.removeEventListener('change', update)
  }, [])
  return desktop
}

function App() {
  const initialPocket = useMemo(() => {
    const url = new URL(window.location.href)
    if (url.pathname === '/pocket' && ['localhost', '127.0.0.1'].includes(url.hostname))
      return parsePocketLink(new URL(url.pathname + url.search, 'https://race-lens.onrender.com'))
    return parsePocketLink(url)
  }, [])
  const initialPocketBoot = useMemo(() => pocketBootstrap(initialPocket), [initialPocket])
  const initialPocketLive = initialPocketBoot.attachLive
  const initialParams = useMemo(() => new URLSearchParams(window.location.search), [])
  const initialCatalogId = initialParams.get('catalog')
  const initialSessionId = initialPocketLive
    ? null
    : (initialPocketBoot.initialSessionId ?? initialParams.get('session'))
  const initialCatalogSeason =
    initialCatalogId && /^\d{4}-/.test(initialCatalogId) ? Number(initialCatalogId.slice(0, 4)) : undefined
  const [mode, setMode] = useState<AppMode>(initialPocket?.mode ?? 'replay')
  const [mobTab, setMobTab] = useState<MobTab>('TIMING')
  const [workspaces, setWorkspaces] = useState(readWorkspaces)
  const [deskPreferences, setDeskPreferences] = useState(readDeskPreferences)
  const [workspaceDraft, setWorkspaceDraft] = useState<WorkspaceLayout | null>(null)
  const [mobileCenter, setMobileCenter] = useState<MobileCenter>(() => readMobileCenter())
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [catalogOpen, setCatalogOpen] = useState(Boolean(initialCatalogId) && !initialPocketLive)
  const [sessionId, setSessionId] = useState<string | null>(initialSessionId)
  const [readyReplayIds, setReadyReplayIds] = useState<string[]>([])
  const [replayPinned, setReplayPinned] = useState(
    initialPocketLive ? false : initialPocketBoot.replayPinned || Boolean(initialParams.get('session')),
  )
  const [sessionNotice, setSessionNotice] = useState<string | null>(null)
  const [sessionError, setSessionError] = useState<string | null>(null)
  const [backendPhase, setBackendPhase] = useState<'connecting' | 'waking' | 'ready'>('connecting')
  const [startupReady, setStartupReady] = useState(false)
  const [readonlyDeployment, setReadonlyDeployment] = useState<boolean | null>(null)
  const [isLiveActive, setIsLiveActive] = useState(initialPocket?.mode === 'live')
  const [liveStatusData, setLiveStatusData] = useState<LiveStatusResult | null>(null)
  const [liveError, setLiveError] = useState<string | null>(null)
  const [liveStopping, setLiveStopping] = useState(false)
  const [signalrAvailable, setSignalrAvailable] = useState(false)
  const closeSettings = useCallback(() => setSettingsOpen(false), [])
  const closeCatalog = useCallback(() => setCatalogOpen(false), [])
  const desktopWorkspace = useDesktopWorkspace()
  const workspace = workspaces[mode]
  const desk = deskPreferences[mode]
  const customEditing = workspaceDraft !== null
  const customWorkspace = workspaceDraft ?? workspace
  const handleWorkspace = useCallback(
    (layout: typeof workspace) => {
      setWorkspaces(writeWorkspace(mode, layout))
    },
    [mode],
  )
  const handleDeskChange = useCallback(
    (next: DeskMode) => {
      if (next === desk) return
      setWorkspaceDraft(null)
      setDeskPreferences(writeDeskPreference(mode, next))
    },
    [desk, mode],
  )
  const handleEditCustom = useCallback(() => {
    if (workspaceDraft) return
    setWorkspaceDraft(workspace)
  }, [workspace, workspaceDraft])
  const handleCustomDone = useCallback(() => {
    if (!workspaceDraft) return
    const saved = saveCustomWorkspace(mode, workspaceDraft)
    setWorkspaces(saved.workspaces)
    setDeskPreferences(saved.desks)
    setWorkspaceDraft(null)
  }, [mode, workspaceDraft])
  const handleMobileCenter = useCallback((center: MobileCenter) => {
    setMobileCenter(writeMobileCenter(center))
  }, [])

  // Driver focus: up to 2 selected IDs; survives scrub/play; resets on session change
  const [selectedIds, setSelectedIds] = useState<string[]>(initialPocket?.focusedDrivers ?? [])

  // PROJECTION toggle — replay only
  const [projection, setProjection] = useState(false)
  // VOICE alerts — speak flags/fastest laps/passes from the feed
  const [voice, setVoice] = useState(false)
  // Center bottom segment tab
  const [centerTab, setCenterTab] = useState<CenterTab>('REVIEW')

  useEffect(() => {
    if (centerTab === 'PACE' && !projection) {
      setCenterTab('REVIEW')
    }
  }, [centerTab, projection])

  // Build DataSource from current mode
  const source = useMemo<DataSource | null>(() => {
    if (mode === 'replay') {
      return sessionId ? { kind: 'replay', sessionId } : null
    }
    return isLiveActive ? { kind: 'live' } : null
  }, [mode, sessionId, isLiveActive])

  const [back, setBack] = useState<{
    returnTo: number
    seek: number
    event: number
    previous: string[]
  } | null>(null)
  const [side, setSide] = useState<MobTab>('FEED')
  const [dark, setDark] = useState(() => {
    try {
      return localStorage.getItem('racelens_theme') === 'dark'
    } catch {
      return false
    }
  })
  useEffect(() => {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light'
    writePersisted('racelens_theme', dark ? 'dark' : 'light')
  }, [dark])
  const [explicit, setExplicit] = useState(
    initialPocket?.atMs ?? (initialParams.get('at')?.trim() ? Number(initialParams.get('at')) : null),
  )
  const replay = useReplay(source, explicit)
  const lang = replay.lang
  useEffect(() => {
    document.documentElement.lang = lang
  }, [lang])
  const scrubReplay = replay.scrub
  const pauseReplay = replay.pause
  const presented = useRef(0)
  const pauseAtFrame = useCallback(() => {
    const ms = Math.round(presented.current)
    if (
      replay.playing &&
      mode === 'replay' &&
      ms > replay.atMs &&
      ms <= replay.atMs + 2000 &&
      document.querySelector('.map svg')
    ) {
      scrubReplay(ms)
    } else pauseReplay()
  }, [mode, replay.playing, replay.atMs, scrubReplay, pauseReplay])
  const ru = lang === 'ru'
  const [seekId, setSeekId] = useState(0)
  useEffect(() => {
    setBack(null)
    setSide(
      initialPocket?.sessionId === sessionId && initialPocket.focusedDrivers.length ? 'INSIGHTS' : 'FEED',
    )
    setMobTab(
      initialPocket?.sessionId === sessionId && initialPocket.focusedDrivers.length ? 'INSIGHTS' : 'TIMING',
    )
  }, [sessionId, mode, initialPocket])
  const feed = useMemo(
    () =>
      replay.feed.filter(
        (item) =>
          item.at_ms <= replay.atMs &&
          (mode === 'live' || isRace(sessionId ?? '') || !/Свет погас|lights out/i.test(item.text)),
      ),
    [mode, replay.feed, replay.atMs, sessionId],
  )
  useVoiceAlerts(feed, voice && replay.playing, replay.lang, mode === 'replay' ? sessionId : 'live')

  const liveDecision = liveLifecycle(liveStatusData, {
    readonly: readonlyDeployment !== false,
    explicitReplay: replayPinned,
    attachedToLive: mode === 'live' && isLiveActive,
  })
  const liveAvailable = liveDecision.canManage || liveDecision.remoteAvailable || isLiveActive

  const adoptReplay = useCallback(
    (id: string) => {
      pauseReplay()
      setMode('replay')
      setIsLiveActive(false)
      setReplayPinned(true)
      setSelectedIds([])
      setWorkspaceDraft(null)
      setCenterTab('REVIEW')
      setSessionNotice(null)
      setSessionError(null)
      setBackendPhase('ready')
      setSessionId(id)
      setCatalogOpen(false)
      const url = new URL(window.location.href)
      setExplicit(null)
      for (const key of ['at', 'mode', 'v', 'drivers']) url.searchParams.delete(key)
      url.searchParams.set('session', id)
      url.searchParams.delete('catalog')
      window.history.replaceState(null, '', url)
    },
    [pauseReplay],
  )

  const adoptLive = useCallback(() => {
    pauseReplay()
    setMode('live')
    setIsLiveActive(true)
    setReplayPinned(false)
    setCatalogOpen(false)
    setLiveError(null)
    setCenterTab('REVIEW')
    setSelectedIds([])
    setWorkspaceDraft(null)
  }, [pauseReplay])

  const pocketTarget = useMemo<PocketTarget | null>(() => {
    const activeSession =
      mode === 'replay' ? sessionId : (replay.state?.session_id ?? liveStatusData?.canonical_session_id)
    if (!activeSession) return null
    return {
      version: 1,
      mode,
      sessionId: activeSession,
      atMs: mode === 'replay' ? replay.atMs : null,
      focusedDrivers: selectedIds,
    }
  }, [
    liveStatusData?.canonical_session_id,
    mode,
    replay.atMs,
    replay.state?.session_id,
    selectedIds,
    sessionId,
  ])

  const loadSessions = useCallback(() => {
    let cancelled = false
    const requestedAtStart = new URLSearchParams(window.location.search).get('session')
    setSessionError(null)
    setBackendPhase('connecting')
    const wakeTimer = window.setTimeout(() => {
      if (!cancelled) setBackendPhase('waking')
    }, 1200)
    listSessions(() => {
      if (!cancelled) setBackendPhase('waking')
    })
      .then((items) => {
        if (cancelled) return
        window.clearTimeout(wakeTimer)
        setReadyReplayIds(items.map((item) => item.session_id))
        const requested = new URLSearchParams(window.location.search).get('session')
        if (requested !== requestedAtStart) {
          setBackendPhase('ready')
          return
        }
        if (initialPocketLive) {
          setBackendPhase('ready')
          return
        }
        const requestedSession = items.find((item) => item.session_id === requested)
        const initialSession = requestedSession?.session_id ?? null
        setSessionId((current) =>
          items.some((item) => item.session_id === current) ? current : initialSession,
        )
        if (requested && !requestedSession) {
          setSessionNotice(requested)
          const url = new URL(window.location.href)
          url.searchParams.delete('session')
          window.history.replaceState(null, '', url)
          setCatalogOpen(true)
        } else {
          setSessionNotice(null)
        }
        setBackendPhase('ready')
      })
      .catch((err: unknown) => {
        if (cancelled) return
        window.clearTimeout(wakeTimer)
        setSessionError(err instanceof Error ? err.message : 'Could not load sessions')
      })
    return () => {
      cancelled = true
      window.clearTimeout(wakeTimer)
    }
  }, [initialPocketLive])

  // Load replay sessions once; the bounded retry covers a sleeping free Render instance.
  useEffect(() => {
    return loadSessions()
  }, [loadSessions])

  // Resolve public/live routing before opening the catalog, so production Live
  // never flashes the replay picker on first load.
  useEffect(() => {
    let cancelled = false
    void Promise.allSettled([getCapabilities(), liveStatus()]).then(([capabilities, status]) => {
      if (cancelled) return
      const readonly = capabilities.status === 'fulfilled' ? capabilities.value.readonly : true
      setReadonlyDeployment(readonly)
      if (capabilities.status === 'fulfilled') {
        setSignalrAvailable(capabilities.value.signalr_available)
      }
      if (status.status === 'fulfilled') {
        setLiveStatusData(status.value)
        const decision = liveLifecycle(status.value, {
          readonly,
          explicitReplay: Boolean(initialSessionId) && !initialPocketLive,
          attachedToLive: initialPocketLive,
        })
        if (!initialPocketLive) {
          if (decision.replaySessionId) adoptReplay(decision.replaySessionId)
          else if (decision.enterLive) adoptLive()
          else if (!initialSessionId) setCatalogOpen(true)
        }
      } else if (!initialSessionId && !initialPocketLive) {
        setCatalogOpen(true)
      }
      setStartupReady(true)
    })
    return () => {
      cancelled = true
    }
  }, [adoptLive, adoptReplay, initialPocketLive, initialSessionId])

  // Public deployments keep discovering lifecycle changes; attached local Live
  // uses the same five-second poll. Failed polls retain the last truthful state.
  useEffect(() => {
    if (!startupReady || !(readonlyDeployment === true || mode === 'live' || isLiveActive)) return
    let cancelled = false
    let inFlight = false
    const poll = () => {
      if (inFlight) return
      inFlight = true
      liveStatus()
        .then((status) => {
          if (cancelled) return
          setLiveStatusData(status)
          const decision = liveLifecycle(status, {
            readonly: readonlyDeployment !== false,
            explicitReplay: replayPinned,
            attachedToLive: mode === 'live' && isLiveActive,
          })
          if (decision.replaySessionId) adoptReplay(decision.replaySessionId)
          else if (decision.enterLive) adoptLive()
        })
        .catch(() => undefined)
        .finally(() => {
          inFlight = false
        })
    }
    const id = window.setInterval(poll, 5000)
    return () => {
      cancelled = true
      window.clearInterval(id)
    }
  }, [adoptLive, adoptReplay, isLiveActive, mode, readonlyDeployment, replayPinned, startupReady])

  // Esc to clear selection
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (document.querySelector('[aria-modal="true"],.catalog-overlay')) return
      if (e.key === 'Escape') {
        setSelectedIds([])
      }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [])

  const handleWidgetAction = useCallback(
    (source: 'battle' | 'strategy' | 'feed', ids: string[], atMs?: number) => {
      const action = workspaceAction(mode, source, ids, atMs)
      if (action.focusIds.length > 0) {
        setSelectedIds(action.focusIds)
        setSide('INSIGHTS')
        setMobTab('INSIGHTS')
        setCenterTab('REVIEW')
      }
      if (action.seekMs !== null) {
        const e = episode(action.seekMs, replay.timeline?.start_ms ?? 0, back?.returnTo ?? replay.atMs)
        setSeekId((x) => x + 1)
        setBack({ ...e, event: action.seekMs, previous: back?.previous ?? selectedIds })
        scrubReplay(e.seek)
      }
    },
    [mode, scrubReplay, back, replay.timeline, replay.atMs, selectedIds],
  )

  const handleSelectDriver = useCallback(
    (id: string) => {
      const next = toggleDriverFocus(selectedIds, id)
      setSide('INSIGHTS')
      setMobTab('INSIGHTS')
      setCenterTab('REVIEW')
      setSelectedIds(next)
    },
    [selectedIds],
  )

  const handleFocusDrivers = useCallback((ids: string[]) => {
    const focused = focusDriverIds(ids)
    if (focused.length === 0) return
    setSelectedIds(focused)
    setSide('INSIGHTS')
    setMobTab('INSIGHTS')
    setCenterTab('REVIEW')
  }, [])

  const handleReplaySeek = useCallback(
    (atMs: number) => {
      setSeekId((n) => n + 1)
      scrubReplay(atMs)
    },
    [scrubReplay],
  )

  const handleModeSwitch = (next: AppMode) => {
    if (next === mode) return
    if (next === 'live' && !liveAvailable) return
    if (next === 'live' && (liveDecision.remoteAvailable || liveStatusData?.is_running)) {
      adoptLive()
      return
    }
    replay.pause()
    setWorkspaceDraft(null)
    setMode(next)
    setIsLiveActive(false)
    setReplayPinned(next === 'replay')
    setLiveError(null)
    setCenterTab('REVIEW')
    setSelectedIds([])
    if (next === 'replay' && !sessionId) {
      // Switching away from Live without a chosen session must land on the
      // catalog, not an empty stage.
      setCatalogOpen(true)
    }
  }

  const handleSessionChange = (id: string) => {
    if (mode === 'replay' && sessionId === id) {
      if (!replay.timeline && replay.error) window.location.reload()
      closeCatalog()
      return
    }
    adoptReplay(id)
  }

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (
        mode !== 'replay' ||
        !replay.timeline ||
        catalogOpen ||
        settingsOpen ||
        e.defaultPrevented ||
        e.metaKey ||
        e.ctrlKey ||
        e.altKey ||
        document.querySelector('[aria-modal=true]') ||
        (e.target instanceof Element &&
          e.target.closest('button,input,select,summary,[role=button],.workspace-widget-header'))
      )
        return
      if (e.code === 'Space') {
        e.preventDefault()
        if (replay.playing) pauseAtFrame()
        else replay.play()
      }
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        e.preventDefault()
        handleReplaySeek(replay.atMs + (e.key === 'ArrowRight' ? 10000 : -10000))
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [catalogOpen, handleReplaySeek, mode, pauseAtFrame, replay, settingsOpen])
  const state = useMemo(
    () =>
      replay.state && mode === 'replay' && isRace(sessionId ?? '')
        ? reconcileTiming(replay.state, replay.positionsData)
        : replay.state,
    [mode, sessionId, replay.state, replay.positionsData],
  )
  const timeline = replay.timeline

  const effectivePositionsData =
    mode === 'live' && state
      ? {
          session_id: 'live',
          start_ms: state.at_ms,
          tick_ms: 1000,
          viewbox: state.viewbox ?? ([600, 400] as [number, number]),
          drivers: Object.fromEntries(
            Object.entries(state.drivers).map(([k, v]) => [
              k,
              [v.x != null && v.y != null ? ([v.x, v.y] as [number, number]) : null],
            ]),
          ),
        }
      : replay.positionsData

  const race =
    mode === 'live' ? !/practice|qualifying/i.test(state?.session_name ?? '') : isRace(sessionId ?? '')
  const rows = useMemo(() => {
    if (!state) return []
    return timingOrder(state.drivers, state.classification, !race).map((driverId) => {
      const d = state.drivers[driverId]
      return { id: driverId, ...d, position: d.rank ?? d.position }
    })
  }, [state, race])

  const sessionStatus =
    !race && state?.session_status === 'formation' ? 'started' : (state?.session_status ?? 'unknown')
  const liveView = livePresentation(liveStatusData, state !== null, replay.error, Date.now(), lang)
  const restartAnnouncement =
    feed.find((item) => item.text.toUpperCase().includes('RACE WILL RESUME AT'))?.text ?? null

  if (!startupReady) {
    return (
      <div className="error-screen wake-screen" role="status" aria-live="polite">
        <div>
          <span className="wake-pulse" />
          <h2>{lang === 'ru' ? 'Подключение' : 'Connecting'}</h2>
          <p>
            {lang === 'ru'
              ? 'Проверяем доступность повторов и прямого эфира.'
              : 'Checking replay and Live availability.'}
          </p>
        </div>
      </div>
    )
  }

  const startupError = !timeline && (sessionError || replay.error)
  if (startupError && mode === 'replay' && !state && !catalogOpen) {
    return (
      <div className="error-screen feed-error" role="alert">
        <div>
          <h2>
            {sessionError
              ? ru
                ? 'Не удалось загрузить список сессий'
                : 'Could not load sessions'
              : ru
                ? 'Не удалось открыть повтор'
                : 'Could not open replay'}
          </h2>
          <small>{viewerError(startupError, lang)}</small>
          <button
            type="button"
            className="primary"
            onClick={sessionError ? loadSessions : () => window.location.reload()}
          >
            {ru ? 'Повторить' : 'Retry'}
          </button>{' '}
          <button onClick={() => setCatalogOpen(true)}>{ru ? 'Архив' : 'Archive'}</button>
        </div>
      </div>
    )
  }

  const hasFocus = selectedIds.length > 0

  // Replay follows the range immediately; live follows the latest stream state.
  let currentLap = 0
  if (mode === 'replay') {
    currentLap = timeline?.session_id === sessionId ? lapAtTime(timeline, replay.atMs) : 0
  } else if (state) {
    const inProgress = state.session_status === 'formation' ? 0 : (state.lap ?? 0) + 1
    currentLap = state.total_laps ? Math.min(inProgress, state.total_laps) : inProgress
  }

  // Build liveLabel for deck clock from current state lap
  const liveLabel = state ? (ru ? 'Только прямой эфир' : 'Live only') : null
  const liveSessionName =
    state?.session_name ??
    (liveStatusData?.replay_session_id ? sessionLabel(liveStatusData.replay_session_id, lang) : null)
  const customDeskVisible = desktopWorkspace && (desk === 'custom' || customEditing)
  const projectionOn = customDeskVisible ? customWorkspace.widgets.pace.visible : projection
  const handleProjection = (value: boolean) => {
    setProjection(value)
    if (customDeskVisible) {
      const next = updateWorkspaceWidget(customWorkspace, mode, 'pace', { visible: value })
      if (customEditing) setWorkspaceDraft(next)
      else handleWorkspace(next)
    }
  }

  const total = state?.total_laps ?? (race && timeline ? lastRecordedLap(timeline) || null : null)
  const weather = formatWeather(state?.weather, lang)
  const dataOnly =
    replay.timingOnly || (mode === 'live' && !!state && !rows.some((d) => d.x != null && d.y != null))

  const review =
    timeline && race && currentLap > 0 ? (
      <LapReview
        key={sessionId}
        lang={lang}
        state={state}
        timeline={timeline}
        lap={currentLap}
        ids={selectedIds}
        onPair={handleFocusDrivers}
        since={back?.seek}
        onSeek={handleReplaySeek}
      />
    ) : null
  const overlay =
    mode === 'replay' && replay.playing && !dataOnly ? (
      <BroadcastOverlay
        feed={feed}
        key={sessionId + '-' + seekId}
        atMs={replay.atMs}
        playing={replay.playing}
        speed={replay.speed}
        lang={lang}
        markers={replay.markers}
      />
    ) : null
  const workspaceWidgets = {
    timing: (
      <TimingTower
        lang={lang}
        timed={!race}
        loading={replay.loading}
        rows={rows}
        battles={replay.battles}
        selectedIds={selectedIds}
        onSelectDriver={handleSelectDriver}
      />
    ),
    battles: (
      <>
        <BattleIntelligence
          lang={lang}
          rows={rows}
          battles={replay.battles}
          currentLap={currentLap}
          totalLaps={total}
          weather={state?.weather}
          weatherObservedAtMs={state?.weather_observed_at_ms}
          atMs={replay.atMs}
          onSelectDriver={handleSelectDriver}
          onSelectBattle={(ids) => handleWidgetAction('battle', ids)}
        />
      </>
    ),
    track: dataOnly ? (
      <p>{ru ? 'Только хронометраж' : 'Timing only'}</p>
    ) : (
      <>
        {customDeskVisible && overlay}
        <TrackMap
          presented={presented}
          lang={lang}
          onSelectDriver={handleSelectDriver}
          key={mode === 'replay' ? (sessionId ?? 'replay') : (state?.session_id ?? 'live')}
          sessionId={mode === 'replay' ? sessionId : (state?.session_id ?? null)}
          atMs={replay.atMs}
          playing={mode === 'replay' && replay.playing}
          playbackSpeed={mode === 'live' ? 1 : replay.speed}
          drivers={state?.drivers ?? {}}
          classification={state?.classification ?? []}
          totalLaps={race ? total : null}
          sessionStatus={sessionStatus}
          controlMode={
            state?.session_phase === 'finished' ? state.finish_condition?.control_mode : state?.control_mode
          }
          sectorFlags={
            state?.session_phase === 'finished' ? state.finish_condition?.sector_flags : state?.sector_flags
          }
          neutralizationStartMs={replay.neutralizationStartMs}
          selectedIds={selectedIds}
          positionsData={effectivePositionsData}
          battles={replay.battles}
          recentPasses={replay.recentPasses}
          live={mode === 'live'}
        />
      </>
    ),
    insights: hasFocus ? (
      <div className="col col-insights col-focus">
        <div className="bar compare">
          {selectedIds.length === 1 ? (
            <select
              aria-label={ru ? 'Сравнить' : 'Compare'}
              value=""
              onChange={(e) => handleSelectDriver(e.target.value)}
            >
              <option value="" disabled>
                {ru ? 'Сравнить с…' : 'Compare with…'}
              </option>
              {rows
                .filter((r) => !selectedIds.includes(r.id))
                .map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.id}
                  </option>
                ))}
            </select>
          ) : (
            <button onClick={() => setSelectedIds([...selectedIds].reverse())}>A ⇄ B</button>
          )}
          <button onClick={() => setSelectedIds([])}>{ru ? 'Сбросить' : 'Clear'}</button>
        </div>
        {customDeskVisible && review}
        <FocusPanel
          key={seekId}
          lang={lang}
          selectedIds={selectedIds}
          drivers={state?.drivers ?? {}}
          sessionId={mode === 'replay' ? sessionId : null}
          live={mode === 'live' && isLiveActive}
          atMs={replay.atMs}
          lap={currentLap}
          onStrategyRequest={mode === 'replay' ? replay.pause : undefined}
          onRemoveDriver={handleSelectDriver}
        />
      </div>
    ) : (
      <InsightPanel
        lang={lang}
        key={sessionId + '-' + seekId + lang}
        insights={mode !== 'replay' || timeline?.session_id === sessionId ? replay.insights : []}
        commentary={mode !== 'replay' || timeline?.session_id === sessionId ? replay.commentary : []}
        selectedIds={selectedIds}
        sessionStatus={sessionStatus}
        sessionId={mode === 'replay' ? sessionId : null}
        atMs={replay.atMs}
        onFocusDrivers={handleFocusDrivers}
      />
    ),
    feed: (
      <RaceFeed
        lang={lang}
        key={sessionId}
        items={feed}
        loading={replay.loading}
        clockOriginMs={
          mode === 'replay' && timeline?.session_id === sessionId ? timeline.lights_out_ms : undefined
        }
        onActivate={(item) => handleWidgetAction('feed', eventDrivers(item), item.at_ms)}
        isActionable={(item) => mode === 'replay' || eventDrivers(item).length > 0}
      />
    ),
    strategy: (mode === 'replay' ? !!sessionId : isLiveActive) ? (
      <StintTimeline
        lang={lang}
        sessionId={mode === 'replay' ? sessionId : null}
        live={mode === 'live'}
        liveData={mode === 'live' ? state?.stints : null}
        currentLap={currentLap}
        order={state?.classification}
        drivers={state?.drivers}
        selectedIds={selectedIds}
        onSelectDriver={handleSelectDriver}
      />
    ) : null,
    pace:
      mode === 'replay'
        ? sessionId && <ForecastStrip key={seekId} lang={lang} sessionId={sessionId} atMs={replay.atMs} />
        : isLiveActive && <ForecastStrip lang={lang} live atMs={replay.atMs} />,
    highlights:
      mode === 'replay' && sessionId ? (
        <HighlightsPanel
          sessionId={sessionId}
          lang={replay.lang}
          untilMs={replay.atMs}
          onSeek={handleReplaySeek}
        />
      ) : null,
    dotd:
      mode === 'replay' && sessionId ? (
        <DriverOfDayPanel
          key={seekId}
          sessionId={sessionId}
          lang={replay.lang}
          sessionStatus={sessionStatus}
          lap={currentLap}
          totalLaps={total}
          atMs={replay.atMs}
        />
      ) : null,
  }

  const tabs: Record<MobTab, string> = ru
    ? { TIMING: 'Позиции', FEED: 'События', INSIGHTS: hasFocus ? 'Выбрано' : 'Анализ' }
    : { TIMING: 'Positions', FEED: 'Events', INSIGHTS: hasFocus ? 'Selected' : 'Analysis' }
  const centerLabels: Record<CenterTab, string> = ru
    ? { REVIEW: 'Разрыв', STRATEGY: 'Шины', PACE: 'Прогноз', BATTLES: 'Темп и борьба' }
    : { REVIEW: 'Gap', STRATEGY: 'Tyres', PACE: 'Outlook', BATTLES: 'Pace & battles' }
  const centerTabs: CenterTab[] = ['BATTLES', 'STRATEGY']
  if (race && mode === 'replay') centerTabs.unshift('REVIEW')
  if (projection) centerTabs.push('PACE')
  const center = centerTabs.includes(centerTab) ? centerTab : centerTabs[0]
  const mobileTabs: MobTab[] = ['TIMING', 'FEED', 'INSIGHTS']
  const liveStale = ['reconnecting', 'stalled', 'failed', 'ended'].includes(liveView.phase)
  const status = state ? (
    <StatusStrip
      lang={lang}
      status={sessionStatus}
      sectorFlags={state?.sector_flags}
      finishCondition={state?.finish_condition}
      atMs={replay.atMs}
      neutralizationStartMs={replay.neutralizationStartMs}
      greenFlag={replay.greenFlag}
      greenFlagText={replay.greenFlagText}
      restartAnnouncement={restartAnnouncement}
      restartAtMs={state?.restart_at_ms}
    />
  ) : null
  return (
    <>
      <SessionCatalog
        lang={lang}
        onLive={
          liveAvailable
            ? () => {
                setCatalogOpen(false)
                handleModeSwitch('live')
              }
            : undefined
        }
        notice={sessionNotice}
        onLang={replay.setLang}
        open={catalogOpen}
        landing={mode === 'replay' && !sessionId}
        initialSeason={initialCatalogSeason}
        readyReplayIds={readyReplayIds}
        onClose={closeCatalog}
        onOpenReplay={handleSessionChange}
      />
      <SettingsDrawer
        key={sessionId}
        dark={dark}
        onDark={setDark}
        open={settingsOpen}
        onClose={closeSettings}
        lang={replay.lang}
        level={replay.level}
        mode={mode}
        liveAvailable={liveAvailable}
        liveNowAvailable={liveDecision.showLiveNow}
        onLang={replay.setLang}
        onLevel={replay.setLevel}
        onModeChange={handleModeSwitch}
        sessionId={mode === 'replay' ? sessionId : null}
        onSeek={mode === 'replay' ? handleReplaySeek : undefined}
        sessionStatus={sessionStatus}
        lap={currentLap}
        totalLaps={total}
        atMs={replay.atMs}
      />
      <TopBar
        status={status}
        onReset={() => {
          setWorkspaceDraft(null)
          handleDeskChange('classic')
          handleMobileCenter('track')
        }}
        onCenter={() => handleMobileCenter(mobileCenter === 'track' ? 'battles' : 'track')}
        center={mobileCenter}
        onFormation={
          race && timeline && timeline.lights_out_ms > timeline.start_ms
            ? () => handleReplaySeek(timeline.start_ms)
            : undefined
        }
        sessionId={mode === 'replay' ? sessionId : null}
        lap={currentLap}
        totalLaps={total}
        lang={replay.lang}
        mode={mode}
        projection={projectionOn}
        desk={desk}
        customEditing={customEditing}
        onDeskChange={handleDeskChange}
        onEditCustom={handleEditCustom}
        onProjection={handleProjection}
        onSettingsOpen={() => setSettingsOpen(true)}
        onCatalogOpen={() => {
          if (mode === 'replay') pauseReplay()
          setCatalogOpen(true)
        }}
        sessionName={mode === 'live' ? liveSessionName : null}
        companion={<CompanionLink lang={lang} target={pocketTarget} />}
      />

      {liveDecision.canManage && mode === 'live' && !isLiveActive && (
        <LiveLobby
          lang={lang}
          signalrAvailable={signalrAvailable}
          onStart={async (y, c, sessionName, source) => {
            setLiveError(null)
            await liveStart(y, c, sessionName, 6, source)
            setIsLiveActive(true)
            const status = await liveStatus()
            setLiveStatusData(status)
          }}
          onStop={() => {
            setIsLiveActive(false)
            setLiveStatusData(null)
          }}
        />
      )}
      {mode === 'live' && isLiveActive && (
        <div className="live-bar" role="status">
          <strong>{liveView.badge}</strong> {liveView.detail}{' '}
          {replay.feedError && viewerError(replay.feedError, lang)}{' '}
          {liveStale && state && (ru ? ' · Кадр устарел' : ' · Stale frame')}
          {liveError && <span className="live-err">{viewerError(liveError, lang)}</span>}
          {liveDecision.canManage && (
            <button
              className="b danger"
              type="button"
              disabled={liveStopping}
              onClick={async () => {
                setLiveStopping(true)
                try {
                  await liveStop()
                  setIsLiveActive(false)
                  setLiveStatusData(null)
                  setLiveError(null)
                } catch (error) {
                  setLiveError(error instanceof Error ? error.message : 'Failed to stop live session')
                } finally {
                  setLiveStopping(false)
                }
              }}
            >
              {lang === 'ru' ? (liveStopping ? 'ОСТАНОВКА…' : 'СТОП') : liveStopping ? 'STOPPING…' : 'STOP'}
            </button>
          )}
        </div>
      )}

      {backendPhase !== 'ready' && mode === 'replay' && !timeline && !state && !catalogOpen && (
        <div className="error-screen wake-screen" role="status" aria-live="polite">
          <div>
            <span className="wake-pulse" />
            <h2>
              {lang === 'ru'
                ? backendPhase === 'waking'
                  ? 'Пробуждаем сервер гонок'
                  : 'Подключение'
                : backendPhase === 'waking'
                  ? 'Waking race server'
                  : 'Connecting'}
            </h2>
            <p>
              {lang === 'ru'
                ? 'После простоя бесплатному хостингу может потребоваться до минуты.'
                : 'Free hosting may need up to a minute after inactivity.'}
            </p>
          </div>
        </div>
      )}

      {((mode === 'replay' && sessionId) || isLiveActive) && (
        <>
          {mode === 'replay' && (replay.error || replay.feedError) && (
            <div className="feed-error" role="alert">
              {viewerError(replay.error || replay.feedError || '', lang)}{' '}
              <button onClick={() => (timeline ? handleReplaySeek(replay.atMs) : window.location.reload())}>
                {ru ? 'Повторить' : 'Retry'}
              </button>
              <button onClick={() => setCatalogOpen(true)}>{ru ? 'Архив' : 'Archive'}</button>
            </div>
          )}
          {back != null && (
            <div className="return">
              <button
                onClick={() => {
                  handleReplaySeek(back.returnTo)
                  setSelectedIds(back.previous)
                  setMobTab('FEED')
                  setSide('FEED')
                  setBack(null)
                }}
              >
                {ru ? '← Вернуться' : '← Return'}
              </button>
              <button onClick={() => handleReplaySeek(back.event)}>
                {ru ? 'К событию' : 'To event'} · {((replay.atMs - back.event) / 1000).toFixed(1)}{' '}
                {ru ? 'с' : 's'}
              </button>
            </div>
          )}
          {customDeskVisible ? (
            <WorkspaceGrid
              lang={lang}
              mode={mode}
              workspace={customWorkspace}
              editing={customEditing}
              widgets={workspaceWidgets}
              onChange={setWorkspaceDraft}
              onDone={handleCustomDone}
              onCancel={() => setWorkspaceDraft(null)}
              onReset={() => setWorkspaceDraft(defaultWorkspace(mode))}
            />
          ) : (
            <div className={'wrap' + (dataOnly ? ' timing-only' : '')} data-mob-tab={mobTab}>
              {workspaceWidgets.timing}
              <div className="stage">
                {overlay}
                {dataOnly ? (
                  <div className="timing-message">
                    {ru
                      ? 'Только хронометраж · координаты недоступны'
                      : 'Timing only · positions unavailable'}
                  </div>
                ) : mobileCenter === 'track' ? (
                  workspaceWidgets.track
                ) : (
                  workspaceWidgets.battles
                )}
              </div>
              <div className="mob-tabbar">
                {mobileTabs.map((t) => (
                  <button
                    key={t}
                    aria-pressed={mobTab === t}
                    onClick={() => {
                      setMobTab(t)
                      if (t !== 'TIMING') setSide(t)
                    }}
                  >
                    {t === 'TIMING' ? (
                      <>
                        <span className="phone-only">{tabs[t]}</span>
                        <span className="tablet-only">{ru ? 'Графики' : 'Charts'}</span>
                      </>
                    ) : (
                      tabs[t]
                    )}
                  </button>
                ))}
              </div>
              <div className="lower">
                <div className="bar">
                  {centerTabs.map((t) => (
                    <button key={t} aria-pressed={t === center} onClick={() => setCenterTab(t)}>
                      {centerLabels[t]}
                    </button>
                  ))}
                </div>
                <div className="pane">
                  {center === 'REVIEW' ? (
                    <>
                      {review}
                      {dataOnly && workspaceWidgets.battles}
                      {!review && state && timeline && (
                        <button onClick={() => handleReplaySeek(timeline.lights_out_ms)}>
                          {ru ? 'К старту' : 'Jump to start'}
                        </button>
                      )}
                    </>
                  ) : center === 'BATTLES' ? (
                    workspaceWidgets.battles
                  ) : center === 'STRATEGY' ? (
                    workspaceWidgets.strategy
                  ) : (
                    workspaceWidgets.pace
                  )}
                </div>
              </div>
              <aside className="side">
                <div className="bar">
                  {mobileTabs.slice(1).map((t) => (
                    <button
                      key={t}
                      aria-pressed={side === t}
                      onClick={() => {
                        setSide(t)
                        setMobTab(t)
                      }}
                    >
                      {tabs[t]}
                    </button>
                  ))}
                </div>
                <div className="pane" key={side}>
                  {weather && (
                    <div className="weather">
                      {weather} ·{' '}
                      {formatWeatherAge(state?.weather, state?.weather_observed_at_ms, replay.atMs, lang)}
                    </div>
                  )}
                  {side === 'FEED' ? (
                    <>
                      {!feed.length && (
                        <p>
                          {ru
                            ? 'Выберите пилота в таблице или на карте.'
                            : 'Select a driver in timing or on the map.'}
                        </p>
                      )}
                      {workspaceWidgets.feed}
                    </>
                  ) : (
                    workspaceWidgets.insights
                  )}
                </div>
              </aside>
            </div>
          )}
          <ReplayDeck
            lang={lang}
            voice={voice}
            onVoice={setVoice}
            timeline={timeline}
            atMs={replay.atMs}
            playing={replay.playing}
            speed={replay.speed}
            markers={replay.markers}
            feed={feed}
            onMoment={(ids, ms) => handleWidgetAction('feed', ids, ms)}
            canScrub={replay.canScrub}
            liveLabel={mode === 'live' ? liveLabel : null}
            livePhase={liveView.phase}
            liveBadge={liveStale && state ? (ru ? 'Кадр устарел' : 'Stale frame') : 'Live'}
            liveDetail={ru ? 'Перемотка недоступна' : 'Seeking unavailable'}
            onScrub={handleReplaySeek}
            onPlay={replay.play}
            onPause={pauseAtFrame}
            onSpeed={replay.setSpeed}
          />
        </>
      )}
    </>
  )
}

createRoot(document.getElementById('root')!).render(<App />)

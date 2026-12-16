import type { Lang } from './replayTypes'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import ReactGridLayout, { useContainerWidth, verticalCompactor } from 'react-grid-layout'
import type { KeyboardEvent, ReactNode } from 'react'
import type { Layout, LayoutItem } from 'react-grid-layout'
import {
  WIDGET_IDS,
  WIDGET_REGISTRY,
  applyWorkspaceLayout,
  moveWorkspaceItem,
  selectDensity,
  updateWorkspaceWidget,
} from './workspace'
import type { WidgetDensity, WidgetId, WorkspaceLayout, WorkspaceMode, WorkspaceWidget } from './workspace'

type Props = {
  lang?: Lang
  mode: WorkspaceMode
  workspace: WorkspaceLayout
  editing: boolean
  widgets: Partial<Record<WidgetId, ReactNode>>
  onChange: (workspace: WorkspaceLayout) => void
  onDone: () => void
  onCancel: () => void
  onReset: () => void
}

const widgetLabel = (id: WidgetId, lang: Lang): string =>
  lang === 'ru'
    ? {
        timing: 'Хронометраж',
        battles: 'Борьба',
        track: 'Трасса',
        insights: 'Аналитика',
        feed: 'Лента гонки',
        strategy: 'Стратегия',
        pace: 'Прогноз темпа',
        highlights: 'Моменты',
        dotd: 'Пилот дня',
      }[id]
    : WIDGET_REGISTRY[id].label

const sameGridItem = (a: WorkspaceWidget, b: LayoutItem) =>
  a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h

const gridItem = (item: WorkspaceWidget): LayoutItem => ({
  i: item.i,
  x: item.x,
  y: item.y,
  w: item.w,
  h: item.h,
  minW: item.minW,
  minH: item.minH,
})

function WorkspaceFrame({
  id,
  lang,
  editing,
  override,
  onDensity,
  onHide,
  onKeyDown,
  children,
}: {
  id: WidgetId
  lang: Lang
  editing: boolean
  override: WidgetDensity
  onDensity: (d: WidgetDensity) => void
  onHide: () => void
  onKeyDown: (event: KeyboardEvent<HTMLElement>) => void
  children: ReactNode
}) {
  const frame = useRef<HTMLElement>(null)
  const [size, setSize] = useState({ width: 1000, height: 1000 })

  useEffect(() => {
    if (!frame.current) return
    const observer = new ResizeObserver(([entry]) => {
      setSize({ width: entry.contentRect.width, height: entry.contentRect.height })
    })
    observer.observe(frame.current)
    return () => observer.disconnect()
  }, [])

  const definition = WIDGET_REGISTRY[id]
  const label = widgetLabel(id, lang)
  const density = selectDensity(size.width, size.height, definition.densities, override)

  return (
    <section
      ref={frame}
      className={`workspace-widget workspace-widget--${id}`}
      data-density={density}
      aria-label={lang === 'ru' ? `Виджет: ${label}` : `${label} widget`}
    >
      {editing && (
        <header
          className="workspace-widget-header workspace-drag-handle"
          tabIndex={0}
          onKeyDown={onKeyDown}
          aria-label={
            lang === 'ru'
              ? `${label}. Стрелки перемещают; Shift со стрелками меняет размер.`
              : `${label}. Arrow keys move; Shift plus arrow keys resize.`
          }
        >
          <span className="workspace-grip" aria-hidden="true">
            ⠿
          </span>
          <strong>{label}</strong>
          {definition.densities.length > 2 && (
            <select
              className="workspace-control"
              aria-label={lang === 'ru' ? 'Плотность' : 'Density'}
              value={override}
              onChange={(e) => onDensity(e.target.value as WidgetDensity)}
              onKeyDown={(e) => e.stopPropagation()}
            >
              {definition.densities.map((d) => (
                <option key={d} value={d}>
                  {lang === 'ru'
                    ? { auto: 'Авто', compact: 'Компактно', summary: 'Сводка', full: 'Полностью' }[d]
                    : d}
                </option>
              ))}
            </select>
          )}
          <button
            type="button"
            className="workspace-widget-hide workspace-control"
            onClick={onHide}
            aria-label={`${lang === 'ru' ? 'Скрыть' : 'Hide'} ${label}`}
            title={`${lang === 'ru' ? 'Скрыть' : 'Hide'} ${label}`}
          >
            ×
          </button>
        </header>
      )}
      <div className="workspace-widget-content">{children}</div>
    </section>
  )
}

export function WorkspaceGrid({
  lang = 'en',
  mode,
  workspace,
  editing,
  widgets,
  onChange,
  onDone,
  onCancel,
  onReset,
}: Props) {
  const { width, containerRef, mounted } = useContainerWidth({ initialWidth: 1600 })
  const [height, setHeight] = useState(0)
  useEffect(() => {
    if (!containerRef.current) return
    const resize = new ResizeObserver(([entry]) => setHeight(entry.contentRect.height))
    resize.observe(containerRef.current)
    return () => resize.disconnect()
  }, [containerRef])
  const visibleIds = useMemo(
    () =>
      WIDGET_IDS.filter(
        (id) =>
          workspace.widgets[id].visible &&
          WIDGET_REGISTRY[id].modes.includes(mode) &&
          widgets[id] !== undefined,
      ),
    [mode, widgets, workspace.widgets],
  )
  const layout = useMemo<Layout>(
    () => visibleIds.map((id) => gridItem(workspace.widgets[id])),
    [visibleIds, workspace.widgets],
  )
  const rows = Math.max(1, ...layout.map((item) => item.y + item.h))
  const rowHeight = editing ? 36 : Math.max(36, Math.floor((height - 8) / rows) - 8)
  const hiddenIds = useMemo(
    () =>
      WIDGET_IDS.filter(
        (id) =>
          !workspace.widgets[id].visible &&
          WIDGET_REGISTRY[id].modes.includes(mode) &&
          widgets[id] !== undefined,
      ),
    [mode, widgets, workspace.widgets],
  )

  const applyLayout = useCallback(
    (nextLayout: Layout) => {
      if (nextLayout.every((next) => sameGridItem(workspace.widgets[next.i as WidgetId], next))) return
      onChange(applyWorkspaceLayout(workspace, mode, nextLayout))
    },
    [mode, onChange, workspace],
  )

  const handleKeyboard = useCallback(
    (id: WidgetId, event: KeyboardEvent<HTMLElement>) => {
      if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return
      event.preventDefault()
      const current = workspace.widgets[id]
      const dx = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0
      const dy = event.key === 'ArrowUp' ? -1 : event.key === 'ArrowDown' ? 1 : 0
      if (event.shiftKey) {
        const minW = current.minW ?? 1
        const minH = current.minH ?? 1
        const w = Math.min(12 - current.x, Math.max(minW, current.w + dx))
        const h = Math.max(minH, current.h + dy)
        const changed = { ...gridItem(current), w, h }
        applyLayout(
          verticalCompactor.compact(
            layout.map((item) => (item.i === id ? changed : item)),
            12,
          ),
        )
        return
      }
      applyLayout(
        moveWorkspaceItem(
          layout,
          id,
          Math.min(12 - current.w, Math.max(0, current.x + dx)),
          Math.max(0, current.y + dy),
        ),
      )
    },
    [applyLayout, layout, workspace.widgets],
  )

  return (
    <div ref={containerRef} className={`workspace-grid-wrap${editing ? ' is-editing' : ' is-locked'}`}>
      {editing && (
        <div
          className="workspace-editbar"
          role="toolbar"
          aria-label={lang === 'ru' ? 'Редактор раскладки' : 'Custom desk editor'}
        >
          <strong>{lang === 'ru' ? 'Настройка раскладки' : 'Edit layout'}</strong>
          {hiddenIds.length > 0 && <span>{lang === 'ru' ? 'Восстановить' : 'Restore'}</span>}
          {hiddenIds.map((id) => (
            <button
              type="button"
              className="b"
              key={id}
              onClick={() => onChange(updateWorkspaceWidget(workspace, mode, id, { visible: true }))}
            >
              {widgetLabel(id, lang)}
            </button>
          ))}
          <button type="button" className="b workspace-edit-reset" onClick={onReset}>
            {lang === 'ru' ? 'Сбросить' : 'Reset'}
          </button>
          <button type="button" className="b" onClick={onCancel}>
            {lang === 'ru' ? 'Отмена' : 'Cancel'}
          </button>
          <button type="button" className="b primary" onClick={onDone}>
            {lang === 'ru' ? 'Готово' : 'Done'}
          </button>
        </div>
      )}
      {mounted && (
        <ReactGridLayout
          className="workspace-grid-canvas"
          width={width}
          layout={layout}
          gridConfig={{ cols: 12, rowHeight, margin: [8, 8], containerPadding: [12, 8] }}
          dragConfig={{
            enabled: editing,
            handle: '.workspace-drag-handle',
            cancel: '.workspace-control',
            bounded: true,
          }}
          resizeConfig={{ enabled: editing, handles: ['se'] }}
          compactor={verticalCompactor}
          onLayoutChange={editing ? applyLayout : undefined}
        >
          {visibleIds.map((id) => (
            <div key={id}>
              <WorkspaceFrame
                id={id}
                lang={lang}
                editing={editing}
                override={workspace.widgets[id].density}
                onDensity={(density) => onChange(updateWorkspaceWidget(workspace, mode, id, { density }))}
                onHide={() => onChange(updateWorkspaceWidget(workspace, mode, id, { visible: false }))}
                onKeyDown={(event) => handleKeyboard(id, event)}
              >
                {widgets[id]}
              </WorkspaceFrame>
            </div>
          ))}
        </ReactGridLayout>
      )}
    </div>
  )
}

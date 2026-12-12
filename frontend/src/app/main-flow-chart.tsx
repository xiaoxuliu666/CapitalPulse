'use client'

import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ECharts, EChartsOption } from 'echarts'
import { Check, MousePointer2, Pin, X } from 'lucide-react'
import {
  displayName, formatTime, formatYi, tradingAxisLabel, tradingTimeOffset,
  FULL_SESSION_SECONDS, NEGATIVE, NEUTRAL, POSITIVE,
} from './flow-format'
import { hitLine, sampleAt, type Position } from './flow-hit'

type Props = {
  remove?: (code: string) => void
  active: boolean
  series: { sector_code: string; sector_name: string; points: [number, number][] }[]
  latest: { sector_code: string; main_net: number }[]
  codes: Set<string>
  flashing: Set<string>
}

type Sector = {
  code: string
  name: string
  latest: number
  color: string
  data: [number, number, number][]
}
type Line = Sector & { points: Position[]; labelY: number }
type Reading = { code: string; index: number; marker: Position }

const dashes = ['', '10 4', '2 4', '10 4 2 4', '16 4 5 4']
const maxPins = dashes.length
const action = 'shrink-0 cursor-pointer rounded-md px-2 py-1.5 hover:bg-slate-200 focus-visible:outline-sky-500 dark:hover:bg-slate-700'

function nearby(lines: Line[], cursor: Position) {
  return lines.flatMap(({ code, points }) => {
    const hit = hitLine(points, cursor)
    return hit ? [{ code, ...hit }] : []
  }).sort((a, b) => a.distance - b.distance)
}

function makePlot(sectors: Sector[], width: number, height: number) {
  const compact = width < 650
  const grid = { top: 26, bottom: 40, left: compact ? 50 : 86, right: compact ? 24 : 208 }
  const right = width - grid.right
  const bottom = height - grid.bottom
  const spanX = right - grid.left
  const spanY = bottom - grid.top
  let min = 0
  let max = 0
  for (const sector of sectors) {
    for (const [, amount] of sector.data) {
      min = Math.min(min, amount)
      max = Math.max(max, amount)
    }
  }
  const pad = Math.max(max - min, 1) * 0.08
  min -= pad
  max += pad
  const duration = FULL_SESSION_SECONDS + (compact ? 0 : 20 * 60)
  const lines = sectors.map((sector, rank) => ({
    ...sector,
    labelY: grid.top + spanY * ((rank + 0.5) / sectors.length),
    points: sector.data.map(([time, amount]) => ({
      x: grid.left + spanX * time / duration,
      y: grid.top + spanY * (max - amount) / (max - min),
    })),
  }))

  // The canvas and the pointer layer must use the same unsampled segments.
  const option: EChartsOption = {
    animation: false,
    grid,
    xAxis: {
      type: 'value', min: 0, max: duration, interval: compact ? 3600 : 1800,
      axisLabel: {
        color: '#94a3b8', hideOverlap: true,
        formatter: (value: number) => value > FULL_SESSION_SECONDS ? '' : tradingAxisLabel(value),
      },
      axisLine: { lineStyle: { color: '#cbd5e1' } },
      splitLine: { show: false },
    },
    yAxis: {
      type: 'value', min, max, name: compact ? '亿元' : '主力净流入（亿元）',
      nameLocation: compact ? 'end' : 'middle', nameGap: compact ? 8 : 54,
      nameTextStyle: { color: '#94a3b8' },
      axisLabel: { color: '#94a3b8', formatter: (v: number) => v.toFixed(max - min < 1 ? 2 : 1) },
      splitLine: { lineStyle: { color: '#e2e8f0', opacity: 0.55 } },
    },
    series: sectors.map(({ code, name, data, color, latest }) => ({
      id: code, name, type: 'line', silent: true, showSymbol: false,
      data, encode: { x: 0, y: 1 }, emphasis: { disabled: true },
      lineStyle: { width: Math.abs(latest) > 1e9 ? 2 : 1.2, color, opacity: 0.82 },
    })),
  }
  return { lines, grid, right, bottom, compact, option }
}

// Moving along a locked curve should not rebuild the entire path on every frame.
const Highlight = memo(function Highlight({ line, dash }: { line: Line; dash: string }) {
  return <polyline points={line.points.map(p => `${p.x},${p.y}`).join(' ')}
    fill="none" stroke={line.color} strokeWidth="3.5" strokeLinejoin="round" strokeDasharray={dash} />
})

export function MainFlowChart({ active, series, latest, codes, flashing, remove }: Props) {
  const container = useRef<HTMLDivElement>(null)
  const [chart, setChart] = useState<ECharts>()
  const [{ width, height }, setSize] = useState({ width: 0, height: 0 })
  const [pins, setPins] = useState<string[]>([])
  const [onlyPins, setOnlyPins] = useState(false)
  const [cursor, setCursor] = useState<Position | null>(null)
  const [menu, setMenu] = useState<{ anchor: Position; hits: { code: string; time: number; marker: Position }[] } | null>(null)
  const [preview, setPreview] = useState<string | null>(null)

  const sectors = useMemo(() => {
    const amounts = new Map(latest.map(item => [item.sector_code, item.main_net]))
    return series.flatMap(item => {
      const code = item.sector_code
      if (!codes.has(code)) return []
      const data: Sector['data'] = []
      for (const [time, value] of item.points) {
        const offset = tradingTimeOffset(time)
        if (offset !== null) data.push([offset, value / 1e8, time])
      }
      if (!data.length) return []
      const amount = amounts.get(code) ?? data.at(-1)![1] * 1e8
      const color = amount > 0 ? POSITIVE : amount < 0 ? NEGATIVE : NEUTRAL
      return [{ code, name: displayName(item.sector_name), latest: amount, color, data }]
    }).sort((a, b) => b.latest - a.latest)
  }, [series, codes, latest])

  const selected = useMemo(() => pins.flatMap(code => sectors.find(s => s.code === code) ?? []), [pins, sectors])
  const filtered = onlyPins && selected.length > 0
  const visible = useMemo(() => filtered ? sectors.filter(s => pins.includes(s.code)) : sectors, [filtered, sectors, pins])
  const { lines, grid, right, bottom, compact, option } = useMemo(
    () => makePlot(visible, width, height), [visible, width, height],
  )

  useEffect(() => {
    const element = container.current!
    let instance: ECharts | undefined
    let disposed = false
    const observer = new ResizeObserver(() => {
      dismiss()
      if (element.clientWidth) setSize({ width: element.clientWidth, height: element.clientHeight })
    })
    observer.observe(element)
    void import('echarts').then(echarts => {
      if (disposed) return
      instance = echarts.init(element, undefined, { renderer: 'canvas' })
      setChart(instance)
    })
    return () => {
      disposed = true
      observer.disconnect()
      instance?.dispose()
    }
  }, [])

  useLayoutEffect(() => {
    if (!active || !chart || !width) return
    if (chart.getWidth() !== width || chart.getHeight() !== height) chart.resize({ width, height })
    chart.setOption(option, { notMerge: true })
  }, [active, chart, width, height, option])

  function dismiss() {
    setMenu(null)
    setCursor(null)
    setPreview(null)
  }

  function clear() {
    dismiss()
    setPins([])
    setOnlyPins(false)
  }

  function toggle(code: string) {
    dismiss()
    const next = selected.map(s => s.code)
    if (next.includes(code)) {
      setPins(next.filter(id => id !== code))
      if (next.length === 1) setOnlyPins(false)
    } else if (next.length < maxPins) {
      setPins([...next, code])
    }
  }

  useEffect(() => {
    if (!active) return
    function escape(event: KeyboardEvent) {
      if (event.key !== 'Escape') return
      if (menu) dismiss()
      else clear()
    }
    window.addEventListener('keydown', escape)
    return () => window.removeEventListener('keydown', escape)
  }, [active, menu])

  function position(event: React.MouseEvent<HTMLDivElement>) {
    const box = event.currentTarget.getBoundingClientRect()
    const x = event.clientX - box.left
    const y = event.clientY - box.top
    return x >= grid.left - 8 && x <= right + 8 && y >= grid.top - 8 && y <= bottom + 8 ? { x, y } : null
  }

  function clickPlot(event: React.MouseEvent<HTMLDivElement>) {
    if (menu) return dismiss()
    const click = position(event)
    // Mouse clicks round fractional CSS pixels. Keep the observation shown on hover.
    const anchor = cursor && click && Math.hypot(cursor.x - click.x, cursor.y - click.y) < 1.5 ? cursor : click
    const hits = anchor ? nearby(lines, anchor) : []
    if (!anchor || !hits.length) return clear()
    if (hits.length === 1) return toggle(hits[0].code)
    // Keep the candidate order and timestamps stable even if a backfill inserts points.
    setMenu({
      anchor,
      hits: hits.map(({ code, index, marker }) => ({
        code, marker, time: lines.find(line => line.code === code)!.data[index][2],
      })),
    })
  }

  const readings: Reading[] = []
  if (menu) {
    for (const hit of menu.hits) {
      const line = lines.find(l => l.code === hit.code)
      if (!line) continue
      const index = line.data.findIndex(sample => sample[2] === hit.time)
      if (index >= 0) readings.push({ code: line.code, index, marker: hit.marker })
    }
  } else if (cursor && selected.length) {
    for (const sector of selected) {
      const line = lines.find(l => l.code === sector.code)!
      if (cursor.x < line.points[0].x - 8 || cursor.x > line.points.at(-1)!.x + 8) continue
      const index = sampleAt(line.points, cursor.x)
      readings.push({ code: line.code, index, marker: line.points[index] })
    }
  } else if (cursor) readings.push(...nearby(lines, cursor))

  const focus = preview ?? readings[0]?.code
  const primary = readings.find(r => r.code === focus) ?? readings[0]
  const anchor = menu?.anchor ?? cursor
  const comparing = selected.length > 0 && !menu
  const dense = !!menu || (!comparing && readings.length > 1)
  const panelWidth = Math.min(276, width - 16)
  const atLimit = selected.length >= maxPins

  return (
    <>
      {!!sectors.length && (
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 bg-slate-50/70 px-3 py-2 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-950/40 dark:text-slate-300">
          {!selected.length ? (
            <span className="flex min-h-7 items-center gap-2">
              <MousePointer2 size={14} /> {compact ? '点按曲线或下方名称锁定，最多 5 个' : '悬停查看板块，点击曲线或名称锁定对比，最多 5 个'}
            </span>
          ) : (
            <>
              <span className="flex items-center gap-1"><Pin size={14} /> 已锁定 {selected.length}/5</span>
              {selected.map((s, index) => (
                <button key={s.code} type="button" aria-label={`解除锁定${s.name}`} onClick={() => toggle(s.code)}
                  className="flex min-h-7 cursor-pointer items-center gap-1 rounded-md border border-slate-200 bg-white px-2 hover:border-sky-400 dark:border-slate-700 dark:bg-slate-900">
                  <svg width="20" height="6" aria-hidden="true"><path d="M0 3 H20" stroke={s.color} strokeWidth="3" strokeDasharray={dashes[index]} /></svg>
                  {s.name} <span className="font-mono">{formatYi(s.latest)}</span> <X size={13} />
                </button>
              ))}
              {atLimit && <span role="status">已达上限，请先解除一个</span>}
              <div className="ml-auto flex items-center gap-1">
                <button type="button" className={action + ' font-medium text-sky-700 dark:text-sky-300'}
                  aria-pressed={filtered} onClick={() => { dismiss(); setOnlyPins(!filtered) }}>
                  {filtered ? '显示全部' : '仅看已锁定'}
                </button>
                <button type="button" className={action} onClick={clear}>清空锁定</button>
              </div>
            </>
          )}
        </div>
      )}
      <div className="relative h-[480px] w-full sm:h-[620px] lg:h-[660px]"
        style={width >= 650 ? { minHeight: visible.length * 21 + 66 } : undefined}>
        <div ref={container} className="absolute inset-0" aria-label="行业主力资金实时曲线" />
        <div className="absolute inset-0" onClick={clickPlot}
          onPointerMove={event => {
            if (!menu && event.pointerType !== 'touch') setCursor(position(event))
          }}
          onPointerLeave={() => setCursor(null)}
        />
        {width > 0 && (
          <svg className="pointer-events-none absolute inset-0 size-full" aria-hidden="true">
            {(focus || selected.length > 0) && (
              <rect x={grid.left} y={grid.top} width={right - grid.left} height={bottom - grid.top}
                className="fill-white dark:fill-slate-900" opacity={0.82} />
            )}
            {lines.map(line => {
              const pin = selected.findIndex(s => s.code === line.code)
              const bright = line.code === focus || pin >= 0
              const end = line.points.at(-1)!
              return (
                <g key={line.code} opacity={bright || (!focus && !selected.length) ? 1 : 0.15}>
                  {bright && <Highlight line={line} dash={dashes[pin] ?? ''} />}
                  {!compact && <line x1={end.x} y1={end.y} x2={right} y2={line.labelY}
                    stroke={line.color} opacity={bright ? 0.85 : 0.34} strokeWidth={bright ? 1.6 : 1} />}
                  <circle cx={end.x} cy={end.y} r={bright ? 4 : 3} fill={line.color} />
                  {flashing.has(line.code) && <circle cx={end.x} cy={end.y} r="6" fill={line.color}
                    className="origin-center [transform-box:fill-box] motion-safe:animate-ping" opacity={0.35} />}
                </g>
              )
            })}
            {primary && (
              <g stroke="#64748b" strokeDasharray="4 4" opacity="0.75">
                <line x1={primary.marker.x} x2={primary.marker.x} y1={grid.top} y2={bottom} />
                <line x1={grid.left} x2={right} y1={primary.marker.y} y2={primary.marker.y} />
              </g>
            )}
            {readings.filter(r => comparing || r === primary).map(r => (
              <circle key={r.code} cx={r.marker.x} cy={r.marker.y} r="5" stroke="white" strokeWidth="2"
                fill={lines.find(l => l.code === r.code)?.color} />
            ))}
          </svg>
        )}
        {anchor && !!readings.length && (
          <div role={menu ? 'group' : 'tooltip'} aria-label={menu ? '选择附近板块' : '板块资金详情'}
            className={`absolute z-20 rounded-xl border border-slate-200 bg-white p-2 text-xs text-slate-700 shadow-lg dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 ${menu ? '' : 'pointer-events-none'}`}
            style={{
              width: panelWidth,
              left: anchor.x + panelWidth + 16 < width ? anchor.x + 12 : Math.max(8, anchor.x - panelWidth - 12),
              top: Math.max(8, Math.min(anchor.y + 12, height - Math.min(readings.length, 6) * 44 - 106)),
            }}>
            {dense && (
              <div className="flex min-h-7 items-center justify-between px-2 font-medium">
                附近有 {readings.length} 个板块
                {menu && <button type="button" className={action} aria-label="关闭候选列表" onClick={dismiss}><X size={14} /></button>}
              </div>
            )}
            <div className="max-h-66 overflow-y-auto overscroll-contain">
              {(menu ? readings : readings.slice(0, 6)).map(r => {
                const line = lines.find(l => l.code === r.code)
                const sample = line?.data[r.index]
                if (!line || !sample) return null
                const [, value, time] = sample
                const prev = line.data[r.index - 1]
                const pinned = pins.includes(line.code)
                const row = (
                  <>
                    <span className="flex items-center gap-1.5">
                      <strong className="truncate">{line.name}</strong>
                      {pinned && menu && <Check size={14} />}
                      <span className="ml-auto font-mono text-[11px] text-slate-500 dark:text-slate-400">{formatTime(time)}</span>
                    </span>
                    <span className="flex items-center justify-between gap-2 tabular-nums">
                      <span className={value >= 0 ? 'text-red-600 dark:text-red-400' : 'text-emerald-700 dark:text-emerald-400'}>
                        {!dense && '主力净流入 '}{formatYi(value * 1e8)}
                      </span>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400">
                        较上次 {prev ? formatYi((value - prev[1]) * 1e8, 3) : '—'}
                      </span>
                    </span>
                  </>
                )
                const style = 'block w-full rounded-md px-2 py-1.5 text-left ' + (r.code === focus ? 'bg-sky-50 dark:bg-sky-950' : '')
                return menu ? (
                  <button key={r.code} type="button" aria-pressed={pinned} disabled={atLimit && !pinned}
                    className={style + ' cursor-pointer disabled:cursor-default disabled:opacity-60'}
                    onPointerEnter={() => setPreview(r.code)} onFocus={() => setPreview(r.code)}
                    onClick={() => toggle(r.code)}>{row}</button>
                ) : <div key={r.code} className={style}>{row}</div>
              })}
            </div>
            {dense && <p className="px-2 pt-1.5 text-slate-500 dark:text-slate-400">
              {menu ? (atLimit ? '已锁定 5 个，请先解除一个' : '点击名称锁定或解除，Esc 关闭') : '点击交叉处，展开选择板块'}
            </p>}
          </div>
        )}
        {!compact && <div className="absolute right-2 flex flex-col" style={{ top: grid.top, bottom: grid.bottom, left: right + 3 }}>
          {lines.map(line => (
            <div key={line.code} className="flex min-h-0 flex-1 items-center">
              {label(line)}
            </div>
          ))}
        </div>}
      </div>
      {compact && !!width && !!lines.length && (
        <div className="grid max-h-52 grid-cols-2 gap-1 overflow-auto border-t border-slate-200 p-2 sm:grid-cols-3 dark:border-slate-700">
          {lines.map(label)}
        </div>
      )}
    </>
  )

  function label(line: Line) {
    const pinned = pins.includes(line.code)
    const bright = pinned || focus === line.code
    const dimmed = !bright && (focus || selected.length)
    return (
      <div key={line.code} className={`group flex min-w-0 w-full items-center ${compact ? 'min-h-11' : 'h-full max-h-8'}`}>
      <button type="button" aria-pressed={pinned}
        aria-label={`${pinned ? '解除锁定' : '锁定'}${line.name}，最新${formatYi(line.latest)}`}
        title={atLimit && !pinned ? '最多锁定 5 个板块，请先解除一个' : line.name}
        onPointerEnter={event => { if (!menu && event.pointerType !== 'touch') setPreview(line.code) }}
        onPointerLeave={() => { if (!menu) setPreview(null) }}
        onFocus={() => { if (!menu) setPreview(line.code) }} onBlur={() => setPreview(null)}
        onClick={() => toggle(line.code)}
        className={`flex min-w-0 flex-1 cursor-pointer items-center justify-between gap-1 rounded px-1 text-xs font-semibold focus-visible:outline-sky-500
          ${compact ? 'min-h-11' : 'h-full max-h-8'}
          ${bright ? 'bg-sky-100 font-bold dark:bg-sky-950' : dimmed ? 'opacity-60' : ''}
          ${line.latest > 0 ? 'text-red-700 dark:text-red-400' : line.latest < 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-500'}`}>
        {pinned && <Check size={12} className="shrink-0" />}
        <span className="truncate">{line.name}</span>
        <span className="ml-auto font-mono">{formatYi(line.latest)}</span>
      </button>
      {remove && <button type="button" aria-label={`移除${line.name}`} title="从当前分组移除"
        className="flex size-5 shrink-0 cursor-pointer items-center justify-center rounded text-slate-500 hover:bg-red-50 hover:text-red-700 focus:opacity-100 [@media(hover:hover)]:opacity-0 group-hover:opacity-100 dark:hover:bg-slate-800"
        onClick={() => { dismiss(); remove(line.code) }}>
        <X size={14}/>
      </button>}
      </div>
    )
  }
}

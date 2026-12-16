import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { LoaderCircle, Pause, Play, RotateCcw, X } from 'lucide-react'
import { formatTime } from './flow-format'
import { loadReplay, replayFrame, replayTime, type Replay } from './flow-replay'

export function useFlowReplay() {
  const request = useRef<AbortController | null>(null)
  const [preparing, setPreparing] = useState(false)
  const [error, setError] = useState('')
  const [track, setTrack] = useState<Replay | null>(null)
  const [speed, setSpeed] = useState(120)
  const [position, setPosition] = useState(0)
  const [running, setRunning] = useState(false)
  const finished = !!track && position >= track.duration
  const playing = running && !finished

  const exit = useCallback(() => {
    request.current?.abort()
    setPreparing(false)
    setError('')
    setTrack(null)
    setRunning(false)
  }, [])
  useEffect(() => () => request.current?.abort(), [])

  async function start(day: string, codes: Set<string>) {
    exit()
    const controller = new AbortController()
    request.current = controller
    setPreparing(true)
    try {
      const data = await loadReplay(day, codes, controller.signal)
      if (controller.signal.aborted) return
      setTrack(data)
      setPosition(0)
      setRunning(true)
    } catch (reason) {
      if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : '无法加载回放数据')
    } finally {
      if (!controller.signal.aborted) setPreparing(false)
    }
  }

  useEffect(() => {
    if (!playing || !track) return
    let last = performance.now()
    const timer = window.setInterval(() => {
      const now = performance.now()
      const advance = (now - last) * speed / 1000
      last = now
      setPosition(p => Math.min(track.duration, p + advance))
    }, 100)
    const pauseHidden = () => { if (document.hidden) setRunning(false) }
    document.addEventListener('visibilitychange', pauseHidden)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', pauseHidden)
    }
  }, [playing, track, speed])

  const time = track && replayTime(track, position)
  const frame = useMemo(() => track && time !== null ? replayFrame(track, time) : null, [track, time])
  function restart() {
    setPosition(0)
    setRunning(true)
  }
  function toggle() {
    if (finished) restart()
    else setRunning(!playing)
  }
  function seek(seconds: number) {
    setRunning(false)
    setPosition(seconds)
  }
  return { start, exit, preparing, error, track, frame, finished, playing, speed, setSpeed, position, restart, toggle, seek }
}

type Player = ReturnType<typeof useFlowReplay>

export function ReplayButton({ player, disabled, start }: { player: Player; disabled: boolean; start: () => void }) {
  const { preparing, track, exit } = player
  return <button type="button" disabled={!track && !preparing && disabled}
    onClick={track || preparing ? exit : start}
    className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-sky-200 bg-sky-50 px-3 text-xs font-medium text-sky-800 hover:bg-sky-100 disabled:cursor-default disabled:opacity-50 dark:border-sky-800 dark:bg-sky-950 dark:text-sky-200">
    {preparing ? <LoaderCircle size={14} className="animate-spin" /> : track ? <X size={14} /> : <Play size={14} />}
    {preparing ? '取消加载' : track ? '退出回放' : '回放'}
  </button>
}

export function ReplayControls({ player }: { player: Player }) {
  const { preparing, error, track, frame, playing, finished, position, speed } = player
  if (error) return <div role="alert" className="px-3 py-2 text-xs text-amber-700">{error}
    <button className="ml-2 underline" onClick={player.exit}>关闭</button></div>
  if (preparing) return <p role="status" className="px-3 py-2 text-xs text-slate-500">正在加载当日分时记录…</p>
  if (!track || !frame) return null
  return <div role="group" aria-label="资金回放控制" className="flex flex-wrap items-center gap-2 border-b border-sky-100 bg-sky-50/60 px-3 py-2 text-xs text-slate-700 dark:border-sky-950 dark:bg-sky-950/30 dark:text-slate-200">
    <button type="button" onClick={player.toggle} className="flex h-8 cursor-pointer items-center gap-1.5 rounded-md bg-sky-700 px-3 font-medium text-white hover:bg-sky-800">
      {playing ? <Pause size={13} /> : <Play size={13} />}
      {playing ? '暂停' : finished ? '重新播放' : '继续'}
    </button>
    <button type="button" onClick={player.restart} aria-label="从头播放" title="从头播放"
      className="cursor-pointer rounded-md p-2 hover:bg-sky-100 dark:hover:bg-sky-900"><RotateCcw size={15} /></button>
    <span className="font-mono font-semibold text-sky-800 dark:text-sky-200">{formatTime(frame.time)}</span>
    <input type="range" aria-label="回放进度" aria-valuetext={formatTime(frame.time)}
      min="0" max={track.duration} value={Math.floor(position)}
      onPointerDown={() => { if (playing) player.toggle() }} onChange={e => player.seek(e.target.valueAsNumber)}
      className="order-last h-6 w-full cursor-pointer accent-sky-700 sm:order-none sm:min-w-24 sm:flex-1" />
    <span className="font-mono text-slate-500 dark:text-slate-400">/ {formatTime(track.end)}</span>
    <select aria-label="回放速度" value={speed} onChange={e => player.setSpeed(Number(e.target.value))}
      className="ml-auto h-8 cursor-pointer rounded-md border border-slate-200 bg-white px-1.5 font-medium dark:border-slate-700 dark:bg-slate-900">
      {[10, 30, 60, 120, 240, 480].map(n => <option key={n} value={n}>{n}×</option>)}
    </select>
  </div>
}

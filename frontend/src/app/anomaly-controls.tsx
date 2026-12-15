import { useEffect, useRef, useState } from 'react'
import { SlidersHorizontal, X } from 'lucide-react'
import { defaults, type Direction, type Settings } from './flow-anomaly'

const storageKey = 'capitalpulse.flow-anomaly.v1'
const presets = [[4, '灵敏'], [5, '标准'], [6, '严格']] as const
const field = 'min-w-0 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-sm dark:border-slate-600 dark:bg-slate-900'
const button = 'cursor-pointer rounded-md px-2 py-1.5 hover:bg-slate-100 dark:hover:bg-slate-700'

function valid(s: Settings) {
  return typeof s?.enabled === 'boolean' && Number.isInteger(s.window) && s.window >= 10 && s.window <= 120
    && Number.isFinite(s.multiple) && s.multiple >= 1 && s.multiple <= 100
    && [s.inflow, s.outflow].every(color => /^#[0-9a-f]{6}$/i.test(color))
}

export function useAnomalySettings() {
  const [settings, setSettings] = useState<Settings>(() => {
    try {
      const cached = JSON.parse(localStorage.getItem(storageKey) ?? 'null')
      if (valid(cached)) return cached
    } catch { /* Unavailable or invalid local preferences. */ }
    return defaults
  })
  const [temporary, setTemporary] = useState(false)

  function save(next: Settings) {
    setSettings(next)
    try {
      localStorage.setItem(storageKey, JSON.stringify(next))
      setTemporary(false)
    } catch {
      setTemporary(true)
    }
  }
  return { settings, temporary, save }
}

type Props = {
  settings: Settings
  save: (next: Settings) => void
  incoming: number
  outgoing: number
  direction: Direction
  only: boolean
  filter: (direction: Direction, only: boolean) => void
}

export function AnomalyControls({ settings, save, incoming, outgoing, direction, only, filter }: Props) {
  const [editing, setEditing] = useState(false)
  const options = [
    ['all', '全部', incoming + outgoing], ['in', '快速流入', incoming], ['out', '快速流出', outgoing],
  ] as const
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-slate-100 px-3 py-2 text-xs text-slate-600 dark:border-slate-800 dark:text-slate-300">
      <label className="flex cursor-pointer items-center gap-1.5 font-medium">
        <input type="checkbox" className="accent-sky-700" checked={settings.enabled}
          onChange={e => save({ ...settings, enabled: e.target.checked })} />
        异动标记
      </label>
      {settings.enabled && <>
        <select aria-label="异动灵敏度" className={field + ' text-xs'}
          value={presets.some(([k]) => k === settings.multiple) ? settings.multiple : 'custom'}
          onChange={e => {
            if (e.target.value === 'custom') setEditing(true)
            else save({ ...settings, multiple: Number(e.target.value) })
          }}>
          {presets.map(([k, name]) => <option key={k} value={k}>{name} · {k} 倍</option>)}
          <option value="custom">自定义{presets.some(([k]) => k === settings.multiple) ? '…' : ` · ${settings.multiple} 倍`}</option>
        </select>
        <div role="group" aria-label="按异动方向筛选" className="flex rounded-lg bg-slate-100 p-0.5 dark:bg-slate-800">
          {options.map(([key, name, count]) => (
            <button key={key} type="button" aria-pressed={direction === key} onClick={() => filter(key, only)}
              className={button + ' whitespace-nowrap tabular-nums aria-pressed:bg-white aria-pressed:font-medium aria-pressed:text-slate-900 aria-pressed:shadow-sm dark:aria-pressed:bg-slate-600 dark:aria-pressed:text-white'}>
              {key !== 'all' && <span aria-hidden="true" className="mr-1" style={{ color: key === 'in' ? settings.inflow : settings.outflow }}>{key === 'in' ? '▲' : '▼'}</span>}
              {name} {count} 段
            </button>
          ))}
        </div>
        <label className="flex cursor-pointer items-center gap-1.5">
          <input type="checkbox" className="accent-sky-700" checked={only} onChange={e => filter(direction, e.target.checked)} />
          仅看异动板块
        </label>
      </>}
      <button type="button" className={button + ' ml-auto flex items-center gap-1'} onClick={() => setEditing(true)}>
        <SlidersHorizontal size={14} />异动设置
      </button>
      {editing && <SettingsDialog value={settings} save={save} close={() => setEditing(false)} />}
    </div>
  )
}

function SettingsDialog({ value, save, close }: { value: Settings; save: Props['save']; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [draft, setDraft] = useState(value)
  useEffect(() => {
    const node = dialog.current!
    node.showModal()
    return () => node.close()
  }, [])
  return (
    <dialog ref={dialog} aria-label="资金异动设置" onCancel={close} onKeyDown={e => e.stopPropagation()}
      className="fixed inset-0 m-auto w-[min(400px,94vw)] rounded-2xl bg-white text-sm text-slate-800 shadow-xl backdrop:bg-slate-950/40 dark:bg-slate-900 dark:text-slate-100">
      <form className="grid gap-4 p-5" onSubmit={e => {
        e.preventDefault()
        if (valid(draft)) { save(draft); close() }
      }}>
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold">资金异动设置</h2>
          <button className={button} type="button" aria-label="关闭异动设置" onClick={close}><X size={16} /></button>
        </div>
        <p className="text-xs leading-5 text-slate-500 dark:text-slate-400">
          每个板块单独计算。用此前窗口内每分钟净流入变化绝对值的第 75 百分位数作基准。至少需要 10 个有效变化，午后重新累计。
        </p>
        <label className="flex items-center justify-between">历史参考窗口（分钟）
          <input type="number" className={field + ' w-24'} min="10" max="120" step="1" required
            value={draft.window || ''} onChange={e => setDraft({ ...draft, window: e.target.valueAsNumber })} />
        </label>
        <label className="flex items-center justify-between">异动倍数
          <input type="number" className={field + ' w-24'} min="1" max="100" step="0.1" required
            value={draft.multiple || ''} onChange={e => setDraft({ ...draft, multiple: e.target.valueAsNumber })} />
        </label>
        {(['inflow', 'outflow'] as const).map(key => (
          <label key={key} className="flex items-center justify-between">
            {key === 'inflow' ? '快速流入颜色' : '快速流出颜色'}
            <input type="color" className="h-8 w-12 cursor-pointer" value={draft[key]} onChange={e => setDraft({ ...draft, [key]: e.target.value })} />
          </label>
        ))}
        <div className="flex items-center gap-2 border-t border-slate-200 pt-3 dark:border-slate-700">
          <button type="button" className={button + ' mr-auto'} onClick={() => setDraft(defaults)}>恢复默认</button>
          <button type="button" className={button} onClick={close}>取消</button>
          <button type="submit" className="cursor-pointer rounded-lg bg-sky-700 px-4 py-2 text-white hover:bg-sky-800">保存</button>
        </div>
      </form>
    </dialog>
  )
}

'use client'

import { useEffect, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, Check, GripVertical, Plus, Search, Settings2, X } from 'lucide-react'
import { displayName } from './flow-format'

type Industry = { code: string; name: string }
type Group = { name: string; codes: string[] }
export type Watchlist = {
  active: string
  groups: Group[]
  excluded: string[]
  revision: number
  catalog: Industry[]
  updated: string
}

export const automatic = '默认市值 Top 30'
export function activeCodes(w: Watchlist) {
  if (w.active) return w.groups.find(g => g.name === w.active)?.codes ?? []
  return w.catalog.filter(s => !w.excluded.includes(s.code)).slice(0, 30).map(s => s.code)
}

function uniqueName(w: Watchlist, base: string) {
  let name = base
  for (let i = 2; w.groups.some(g => g.name === name); i++) name = base + i
  return name
}

// Editing the automatic ranking makes a snapshot, leaving the default available.
export function setCodes(w: Watchlist, codes: string[]): Watchlist {
  if (!w.active) {
    const name = uniqueName(w, '我的自选')
    return { ...w, active: name, groups: [...w.groups, { name, codes }] }
  }
  return { ...w, groups: w.groups.map(g => g.name === w.active ? { ...g, codes } : g) }
}

function exclude(w: Watchlist, code: string) {
  return {
    ...w,
    excluded: [...w.excluded, code],
    groups: w.groups.map(g => ({ ...g, codes: g.codes.filter(c => c !== code) })),
  }
}

// The industry names use simplified Chinese. Use the browser's pinyin collation
// and handle polyphonic characters in the industry vocabulary explicitly.
const collator = new Intl.Collator('zh-CN-u-co-pinyin')
const initials = 'abcdefghjklmnopqrstwxyz'
const boundaries = [...'阿八嚓搭蛾发噶哈击喀垃妈拿哦趴七然撒他挖西压匝']
export function matchesIndustry(s: Industry, text: string) {
  const q = text.trim().toLowerCase()
  if (!q || s.name.toLowerCase().includes(q) || s.code.toLowerCase().includes(q)) return true
  return [...displayName(s.name).replaceAll('银行', 'yh').replaceAll('行业', 'hy').replaceAll('乘用', 'cy')]
    .map(c => {
      if (/[a-z]/i.test(c)) return c.toLowerCase()
      let index = boundaries.length - 1
      while (index > 0 && collator.compare(c, boundaries[index]) < 0) index--
      return initials[index]
    }).join('').includes(q)
}

const button = 'inline-flex shrink-0 cursor-pointer items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium hover:bg-slate-50 disabled:cursor-default disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:hover:bg-slate-800'
const input = 'h-9 min-w-0 rounded-lg border border-slate-200 bg-white px-2 text-sm outline-sky-500 dark:border-slate-700 dark:bg-slate-900'
const icon = 'cursor-pointer rounded p-1.5 hover:bg-slate-200 disabled:opacity-25 dark:hover:bg-slate-700'
const primary = 'cursor-pointer rounded-lg bg-sky-700 px-4 py-2 text-sm font-medium text-white hover:bg-sky-800 disabled:opacity-50'

type Props = {
  value: Watchlist
  busy: boolean
  error: string | null
  save: (value: Watchlist) => Promise<boolean>
}

function GroupPicker({ value, change, busy }: { value: Watchlist; change: (w: Watchlist) => void; busy: boolean }) {
  return <select aria-label="当前板块分组" value={value.active} disabled={busy} className={input + ' max-w-44 font-medium'}
    onChange={event => change({ ...value, active: event.target.value })}>
    <option value="">{automatic}</option>
    {value.groups.map(g => <option key={g.name} value={g.name}>{g.name}</option>)}
  </select>
}

export function WatchToolbar(props: Props & {
  query: string
  setQuery: (query: string) => void
  matchedCount: number
  children?: React.ReactNode
}) {
  const { value, busy, save, error, query, setQuery, matchedCount } = props
  const [open, setOpen] = useState(false)
  const [editing, setEditing] = useState(false)
  const codes = activeCodes(value)
  const results = query.trim() ? value.catalog.filter(s => matchesIndustry(s, query)) : []

  function add(s: Industry) {
    if (busy || codes.includes(s.code) || value.excluded.includes(s.code)) return
    setOpen(false)
    void save(setCodes(value, [...codes, s.code]))
  }

  return <div className="relative z-20 border-b border-slate-100 px-3 py-2 text-slate-700 dark:border-slate-800 dark:text-slate-200">
    <div className="flex flex-wrap items-center gap-2">
      <GroupPicker value={value} busy={busy} change={save} />
      <div className="relative order-last w-full sm:order-none sm:w-auto sm:min-w-44 sm:max-w-sm sm:flex-1"
        onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false) }}>
        <Search size={15} className="absolute left-3 top-2.5 text-slate-400" />
        <input className={input + ' w-full pl-9 pr-9'} aria-label="搜索板块" placeholder="搜索板块 · 名称 / 拼音首字母 / 代码"
          value={query} disabled={busy} onFocus={() => setOpen(true)}
          onChange={event => { setQuery(event.target.value); setOpen(true) }}
          onKeyDown={event => {
            if (event.nativeEvent.isComposing) return
            if (event.key === 'Escape' && open) { event.stopPropagation(); setOpen(false) }
            if (event.key === 'Enter') setOpen(false)
          }} />
        {query && <button type="button" aria-label="清空板块搜索"
          className={icon + ' absolute right-1 top-1'}
          onClick={() => { setQuery(''); setOpen(false) }}><X size={15} /></button>}
        {open && query.trim() && (
          <div className="absolute inset-x-0 top-10 max-h-64 overflow-auto rounded-xl border border-slate-200 bg-white p-1 text-sm shadow-lg dark:border-slate-700 dark:bg-slate-900">
            {!results.length && <p className="p-3 text-xs">未找到匹配的申万二级行业</p>}
            {results.map(s => {
              const blocked = value.excluded.includes(s.code)
              const included = codes.includes(s.code)
              return <div key={s.code} className="flex items-center gap-2 rounded-lg p-2">
                {displayName(s.name)} <span className="font-mono text-xs text-slate-500">{s.code}</span>
                {included || blocked
                  ? <span className="ml-auto text-xs text-slate-500">{blocked ? '已排除，请先恢复' : '已添加'}</span>
                  : <button type="button" className={button + ' ml-auto'} disabled={busy}
                    aria-label={`添加${displayName(s.name)}`} onClick={() => add(s)}>＋ 添加</button>}
              </div>
            })}
          </div>
        )}
      </div>
      <span className="text-xs text-slate-500 dark:text-slate-400">
        {busy ? '保存中…' : query.trim() ? `匹配 ${matchedCount} / ${codes.length} 个` : `已选 ${codes.length} 个`}
      </span>
      <div className="ml-auto flex flex-wrap items-center gap-2">
        {props.children}
        <button type="button" className={button} disabled={busy}
          onClick={() => { setEditing(true); setOpen(false) }}><Settings2 size={15} />板块管理</button>
      </div>
    </div>
    {error && !editing && <p role="alert" className="mt-1 text-xs text-amber-700 dark:text-amber-300">{error}</p>}
    {editing && <Manager {...props} close={() => setEditing(false)} />}
  </div>
}

function Manager({ value, busy, save, error, close }: Props & { close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [draft, setDraft] = useState(value)
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('全部')
  const [drag, setDrag] = useState('')
  const codes = activeCodes(draft)
  const byCode = new Map(draft.catalog.map(s => [s.code, s]))
  const invalid = draft.groups.some(g => !g.name.trim() || g.name.trim() === automatic
    || draft.groups.some(other => other !== g && g.name.trim() === other.name.trim()))
  const options = draft.catalog.filter(s => {
    if (!matchesIndustry(s, query)) return false
    if (filter === '已排除') return draft.excluded.includes(s.code)
    if (draft.excluded.includes(s.code)) return false
    return filter === '全部' || codes.includes(s.code) === (filter === '已添加')
  })
  useEffect(() => {
    const node = dialog.current!
    node.showModal()
    return () => node.close()
  }, [])

  function move(code: string, to: number) {
    const order = codes.filter(c => c !== code)
    order.splice(to, 0, code)
    setDraft(setCodes(draft, order))
  }

  function create() {
    const name = uniqueName(draft, '新分组')
    setDraft({ ...draft, active: name, groups: [...draft.groups, { name, codes: [] }] })
  }

  return <dialog ref={dialog} aria-label="板块管理" onCancel={event => { event.preventDefault(); if (!busy) close() }}
    onKeyDown={event => event.stopPropagation()}
    className="fixed inset-0 m-auto max-h-[92dvh] w-[min(880px,96vw)] rounded-2xl bg-white text-sm text-slate-800 shadow-2xl backdrop:bg-slate-950/40 dark:bg-slate-900 dark:text-slate-100">
    <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-700">
      <h2 className="text-base font-semibold">板块管理</h2>
      <button type="button" aria-label="关闭板块管理" disabled={busy} className={icon} onClick={close}><X size={18} /></button>
    </div>
    <fieldset disabled={busy} className="min-w-0 p-4">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <GroupPicker value={draft} change={setDraft} busy={busy} />
        <button className={button} onClick={create}><Plus size={14}/>新建分组</button>
        {!!draft.active && <>
          <input className={input + ' w-36'} aria-label="分组名称" maxLength={24} value={draft.active === ' ' ? '' : draft.active}
            onChange={event => {
              const name = event.target.value || ' '
              if (name !== draft.active && draft.groups.some(g => g.name === name)) return
              setDraft({ ...draft, active: name, groups: draft.groups.map(g => g.name === draft.active ? { ...g, name } : g) })
            }}/>
          <button className={button} onClick={() => {
            if (window.confirm(`删除分组“${draft.active}”？已有行情记录会保留。`))
              setDraft({ ...draft, active: '', groups: draft.groups.filter(g => g.name !== draft.active) })
          }}>删除分组</button>
        </>}
      </div>
      <div className="grid min-w-0 gap-3 sm:grid-cols-[1.15fr_1fr]">
        <section className="min-w-0 rounded-xl border border-slate-200 dark:border-slate-700">
          <div className="p-2">
            <input aria-label="筛选行业" placeholder="名称、拼音首字母或代码" className={input + ' w-full'} value={query} onChange={e => setQuery(e.target.value)}/>
            <div className="mt-2 flex gap-1 text-xs">
              {['全部','已添加','未添加','已排除'].map(f => <button key={f} aria-pressed={filter === f} onClick={() => setFilter(f)}
                className="cursor-pointer rounded-md px-2 py-1.5 aria-pressed:bg-sky-100 aria-pressed:text-sky-800 dark:aria-pressed:bg-sky-900 dark:aria-pressed:text-sky-100">
                {f}{f === '已排除' && ` ${draft.excluded.length}`}
              </button>)}
            </div>
          </div>
          <div className="h-[min(34dvh,340px)] overflow-y-auto px-2">
            {options.map(s => <div key={s.code} className="flex min-h-10 items-center gap-1 rounded-lg px-1 hover:bg-slate-50 dark:hover:bg-slate-800">
              <span className="truncate">{displayName(s.name)}</span>
              <span className="font-mono text-xs text-slate-500">{s.code}</span>
              {filter === '已排除' ?
                <button className={icon + ' ml-auto text-xs'} onClick={() => setDraft({ ...draft, excluded: draft.excluded.filter(c => c !== s.code) })}>恢复</button>
                : <>
                  <button className={icon + ' ml-auto flex items-center text-xs text-sky-700 disabled:opacity-65 dark:text-sky-300'} disabled={codes.includes(s.code)}
                    onClick={() => setDraft(setCodes(draft, [...codes, s.code]))}>
                    {codes.includes(s.code) ? <><Check size={13}/>已添加</> : <><Plus size={13}/>添加</>}
                  </button>
                  <button className={icon + ' text-xs'} aria-label={`排除${s.name}`} onClick={() => setDraft(exclude(draft, s.code))}>排除</button>
                </>}
            </div>)}
            {!options.length && <p className="p-4 text-center text-slate-500">暂无匹配行业</p>}
          </div>
        </section>
        <section className="min-w-0 rounded-xl border border-slate-200 dark:border-slate-700">
          <div className="flex h-12 items-center gap-2 px-3">
            <strong className="truncate">{draft.active || automatic}</strong><span className="text-xs">{codes.length} 个</span>
            <button className={icon + ' ml-auto shrink-0 text-xs'} onClick={() => setDraft(setCodes(draft, []))}>清空选择</button>
          </div>
          <div className="h-[min(34dvh,340px)] overflow-y-auto px-2 sm:h-[calc(min(34dvh,340px)+40px)]">
            {codes.map((code, index) => {
              const name = displayName(byCode.get(code)?.name ?? code)
              return <div key={code} draggable onDragStart={() => setDrag(code)} onDragEnd={() => setDrag('')}
                onDragOver={event => event.preventDefault()} onDrop={event => { event.preventDefault(); if (drag) move(drag, index) }}
                className="flex h-10 cursor-grab items-center gap-1 rounded-lg px-1 hover:bg-slate-50 dark:hover:bg-slate-800">
                <GripVertical size={15} className="text-slate-400"/><span className="mr-auto truncate">{name}</span>
                <button className={icon} aria-label={`上移${name}`} disabled={!index} onClick={() => move(code, index-1)}><ArrowUp size={14}/></button>
                <button className={icon} aria-label={`下移${name}`} disabled={index === codes.length-1} onClick={() => move(code, index+1)}><ArrowDown size={14}/></button>
                <button className={icon} aria-label={`移除${name}`} onClick={() => setDraft(setCodes(draft, codes.filter(c => c !== code)))}><X size={15}/></button>
              </div>
            })}
            {!codes.length && <p className="p-4 text-center text-slate-500">请从行业列表添加板块</p>}
          </div>
        </section>
      </div>
      <p className="mt-3 text-xs leading-5 text-slate-500 dark:text-slate-400">
        移除只影响当前分组。排除会从所有分组移除，默认榜单也会跳过。修改默认名单将另存为自选。
      </p>
      <p className="text-xs text-slate-500">行业目录更新于 {draft.updated} · 共 {draft.catalog.length} 个</p>
      {(error || invalid) && <p role="alert" className="mt-2 text-amber-700 dark:text-amber-300">{invalid ? '请填写唯一的分组名称' : error}</p>}
      <div className="sticky bottom-0 mt-4 flex flex-wrap items-center gap-2 bg-white py-1 dark:bg-slate-900">
        <button className={button + ' mr-auto'} onClick={() => setDraft({ ...draft, active: '' })}>恢复默认 Top 30</button>
        <button className={button} onClick={close}>取消</button>
        <button className={primary} disabled={invalid || busy} onClick={async () => {
          if (await save(draft)) close()
        }}>{busy ? '保存中…' : '保存应用'}</button>
      </div>
    </fieldset>
  </dialog>
}

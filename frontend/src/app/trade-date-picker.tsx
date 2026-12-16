import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react'

type Props = {
  today: string
  dates?: string[]
  value: string
  change: (date: string) => void
}

export function TradeDatePicker({ today, dates, value, change }: Props) {
  const days = ['', ...(dates ?? [])]
  const index = days.indexOf(value)
  const arrow = 'h-full cursor-pointer px-1.5 hover:bg-sky-50 disabled:cursor-default disabled:opacity-30 dark:hover:bg-slate-800'
  const control = 'h-full min-w-0 cursor-pointer bg-transparent px-1 font-medium tabular-nums dark:bg-slate-900'
  return <div className="flex items-center gap-1 text-xs">
    <div className={`flex h-9 items-center rounded-lg border ${value
      ? 'border-sky-400 bg-sky-50 text-sky-800 dark:bg-sky-950 dark:text-sky-200'
      : 'border-slate-200 dark:border-slate-700'}`}>
      {dates ? <>
        <button className={arrow} aria-label="上一个有记录的日期" disabled={!days[index + 1]}
          onClick={() => change(days[index + 1])}><ChevronLeft size={15} /></button>
        <CalendarDays size={14} aria-hidden />
        <select className={control} aria-label="查看日期" value={value} onChange={e => change(e.target.value)}>
          <option value="">今天 · {today.slice(5)}</option>
          {dates.map(day => <option key={day} value={day}>{day}</option>)}
        </select>
        <button className={arrow} aria-label="下一个日期" disabled={index <= 0}
          onClick={() => change(days[index - 1])}><ChevronRight size={15} /></button>
      </> : (
        // Older running collectors already accept trade_date but omit the date index.
        <input className={control} type="date" aria-label="查看日期" max={today} value={value || today}
          onChange={e => {
            const day = e.target.value
            if (day && day <= today) change(day === today ? '' : day)
          }} />
      )}
    </div>
    {value && <button className="cursor-pointer rounded px-1.5 py-2 font-medium text-sky-700 hover:bg-sky-50 dark:text-sky-300 dark:hover:bg-slate-800"
      onClick={() => change('')}>今天</button>}
  </div>
}

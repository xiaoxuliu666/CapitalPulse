import { tradingTimeOffset } from './flow-format'

export type DetailPoint = [number, number, number, number, number, number]
export type DetailSectorSeries = {
  rank: number
  sector_code: string
  sector_name: string
  points: DetailPoint[]
}

export type DetailHistoryPage = {
  trade_date: string
  page: number
  page_size: number
  total_items: number
  total_pages: number
  series: DetailSectorSeries[]
}

// Give 11:30 and 13:00 separate ticks even though they share an x coordinate.
const lunchSkip = 90 * 60 - 1

export function buildReplay(day: string, series: DetailSectorSeries[]) {
  const noon = Date.parse(day + 'T11:30:00+08:00') / 1000
  const open = noon - 7200
  const close = noon + 90 * 60 + 7200
  let start = Infinity
  let end = -Infinity
  const tracks = series.map(s => {
    const points = s.points.filter(([t]) => t >= open && t <= close && tradingTimeOffset(t) !== null)
    if (points.length) {
      start = Math.min(start, points[0][0])
      end = Math.max(end, points[points.length - 1][0])
    }
    return { ...s, points }
  })
  if (end <= start) throw new Error('至少需要两个不同时间的行情记录才能回放')
  const skip = start <= noon && end > noon ? lunchSkip : 0
  return { tracks, start, end, noon, skip, duration: end - start - skip }
}

export type Replay = ReturnType<typeof buildReplay>

export function replayTime(replay: Replay, position: number) {
  const t = replay.start + Math.floor(Math.max(0, Math.min(position, replay.duration)))
  return t > replay.noon ? t + replay.skip : t
}

export function replayFrame(replay: Replay, time: number) {
  const series = replay.tracks.map(s => {
    let lo = 0
    let hi = s.points.length
    while (lo < hi) {
      const mid = (lo + hi) >>> 1
      if (s.points[mid][0] <= time) lo = mid + 1
      else hi = mid
    }
    return { ...s, points: s.points.slice(0, lo) }
  })
  const latest = series.flatMap(({ sector_code, sector_name, points }) => {
    const last = points.at(-1)
    if (!last) return []
    const [source_time, main_net, super_large_net, large_net, mid_net, small_net] = last
    return [{ sector_code, sector_name, source_time, main_net, super_large_net, large_net, mid_net, small_net }]
  })
  return { series, latest, time }
}

// Load the five metrics once. Playback and seeking never request another quote.
export async function loadReplay(day: string, codes: Set<string>, signal: AbortSignal) {
  const series: DetailSectorSeries[] = []
  for (let page = 1; ; page++) {
    const query = new URLSearchParams({ watchlist: 'true', trade_date: day, page: String(page) })
    const response = await fetch(`/api/finance/sector-flow/detail-history?${query}`, { signal, cache: 'no-store' })
    const payload = await response.json()
    const data: DetailHistoryPage = payload.data
    if (!response.ok || payload.code !== 200 || !data) throw new Error(payload.msg || '回放数据加载失败')
    if (data.trade_date !== day || data.page !== page || data.total_items !== codes.size || !data.page_size) {
      throw new Error('日期或分组已变化，请重新回放')
    }
    series.push(...data.series)
    if (page >= data.total_pages) break
  }
  const loaded = new Set(series.map(s => s.sector_code))
  if (series.length !== codes.size || [...codes].some(code => !loaded.has(code))) {
    throw new Error('分组已变化，请重新回放')
  }
  return buildReplay(day, series)
}

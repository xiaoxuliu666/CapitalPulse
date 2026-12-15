export type PlotSample = [offset: number, amountYi: number, timestamp: number]
export type Anomaly = {
  start: number
  end: number
  from: number
  to: number
  change: number
  peak: number
}
export type Direction = 'all' | 'in' | 'out'
export const defaults = {
  enabled: true, window: 20, multiple: 5, inflow: '#e57208', outflow: '#2563eb',
}
export type Settings = typeof defaults

export function matchesDirection(a: Anomaly, direction: Direction) {
  return direction === 'all' || (a.change > 0) === (direction === 'in')
}

// Use only completed minutes. Keep the original indices for drawing the exact
// intraminute path, including turns that would be lost by joining endpoints.
export function detectAnomalies(
  samples: PlotSample[], settings: Settings, asOf: number,
): Anomaly[] {
  if (!settings.enabled) return []
  const closes = new Map<number, number>()
  samples.forEach(([, , time], index) => {
    const minute = Math.ceil(time / 60)
    if (minute * 60 <= asOf && minute * 60 - time <= 45) closes.set(minute, index)
  })

  const result: Anomaly[] = []
  const history: { minute: number; size: number }[] = []
  for (const [minute, end] of closes) {
    const start = closes.get(minute - 1)
    if (start === undefined) continue
    const elapsed = samples[end][2] - samples[start][2]
    if (elapsed < 30 || elapsed > 90) continue
    // Absolute minutes separate trading days and the 90-minute lunch break.
    // Also reset at noon for custom windows longer than the break.
    const session = Math.floor((minute + 8 * 60) / 720)
    while (history.length && (minute - history[0].minute > settings.window
      || Math.floor((history[0].minute + 8 * 60) / 720) !== session)) history.shift()

    const delta = samples[end][1] - samples[start][1]
    // Compare in fen so subtracting amounts expressed in 亿元 does not
    // turn an exact threshold into a near miss (e.g. 0.15 - 0.10).
    const size = Math.abs(Math.round(samples[end][1] * 1e10) - Math.round(samples[start][1] * 1e10))
    if (history.length >= 10 && size > 0) {
      const sorted = history.map(h => h.size).sort((a, b) => a - b)
      const baseline = sorted[Math.ceil(sorted.length * 0.75) - 1]
      if (baseline > 0 && size >= baseline * settings.multiple) {
        const previous = result.at(-1)
        const ratio = size / baseline
        if (previous && previous.end === start && Math.sign(previous.change) === Math.sign(delta)) {
          previous.end = end
          previous.to = minute * 60
          previous.change = samples[end][1] - samples[previous.start][1]
          previous.peak = Math.max(previous.peak, ratio)
        } else {
          result.push({ start, end, from: (minute - 1) * 60, to: minute * 60, change: delta, peak: ratio })
        }
      }
    }
    history.push({ minute, size })
  }
  return result
}

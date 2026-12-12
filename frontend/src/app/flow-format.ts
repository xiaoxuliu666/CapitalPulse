export const POSITIVE = '#c9363e'
export const NEGATIVE = '#16865b'
export const NEUTRAL = '#64748b'
const MORNING_START_SECONDS = 9 * 3600 + 30 * 60
const MORNING_END_SECONDS = 11 * 3600 + 30 * 60
const AFTERNOON_START_SECONDS = 13 * 3600
const AFTERNOON_END_SECONDS = 15 * 3600
const HALF_DAY_SECONDS = 2 * 3600
export const FULL_SESSION_SECONDS = 4 * 3600

const timeFormatter = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
})

export function formatTime(timestamp?: number | null): string {
  if (!timestamp) return '--:--:--'
  return timeFormatter.format(new Date(timestamp * 1000))
}

export function tradingTimeOffset(timestamp: number): number | null {
  // China Standard Time has no daylight-saving transition. Shift to CST and
  // read with UTC getters so the chart behaves identically in every browser.
  const cst = new Date((timestamp + 8 * 3600) * 1000)
  const seconds = cst.getUTCHours() * 3600
    + cst.getUTCMinutes() * 60
    + cst.getUTCSeconds()
  if (seconds >= MORNING_START_SECONDS && seconds <= MORNING_END_SECONDS) {
    return seconds - MORNING_START_SECONDS
  }
  if (seconds >= AFTERNOON_START_SECONDS && seconds <= AFTERNOON_END_SECONDS) {
    return HALF_DAY_SECONDS + seconds - AFTERNOON_START_SECONDS
  }
  return null
}

export function tradingAxisLabel(value: number): string {
  const offset = Math.round(value)
  if (offset === HALF_DAY_SECONDS) return '11:30/13:00'
  const seconds = offset < HALF_DAY_SECONDS
    ? MORNING_START_SECONDS + offset
    : AFTERNOON_START_SECONDS + offset - HALF_DAY_SECONDS
  const hour = Math.floor(seconds / 3600)
  const minute = Math.floor((seconds % 3600) / 60)
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`
}

export function formatYi(value: number, digits = 2): string {
  return `${value >= 0 ? '+' : ''}${(value / 1e8).toFixed(digits)}亿`
}

export function displayName(value: string): string {
  return value.replace(/(?:Ⅱ|II|ii)$/u, '')
}

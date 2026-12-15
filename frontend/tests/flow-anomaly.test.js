import { expect, test } from 'bun:test'
import { defaults, detectAnomalies, matchesDirection } from '../src/app/flow-anomaly'
import { tradingTimeOffset } from '../src/app/flow-format'

const start = Date.parse('2026-12-14T09:30:00+08:00') / 1000
const afternoon = start + 210 * 60
const point = (time, amount) => [tradingTimeOffset(time), amount, time]
function series(changes, at = start) {
  let amount = 0
  return [point(at, 0), ...changes.map((v, i) => point(at + 60 * (i + 1), amount += v))]
}
const baseline = Array(10).fill(1)
const detect = (changes, options = {}) =>
  detectAnomalies(series(changes), { ...defaults, ...options }, Infinity)

test('no shared amount floor, no self-inclusion and exactly ten prior changes required', () => {
  expect(detect([...Array(9).fill(1), 50])).toHaveLength(0)
  expect(detect([...baseline, 5].map(n => n / 1e8))[0].peak).toBe(5)
  expect(detect([...baseline, 5].map(n => n / 100))).toHaveLength(1)
  expect(detect([...baseline, 4].map(n => n * 100))).toHaveLength(0)
  expect(detect([...Array(10).fill(0), 50])).toHaveLength(0)
  expect(detect([...baseline, 6], { enabled: false })).toHaveLength(0)
})

test('nearest-rank P75 of absolute changes uses only the configured lookback', () => {
  const changes = [...Array(10).fill(20), ...Array(7).fill(-1), -2, 3, 4, -10]
  expect(detect(changes)).toHaveLength(0)
  expect(detect(changes, { window: 10 })[0].peak).toBe(5)
  expect(detect(changes, { window: 10, multiple: 6 })).toHaveLength(0)
})

test('merge adjacent moves in one direction, separate reversals and pauses', () => {
  const events = detect([...baseline, 6, 8, -7, 1, -12])
  expect(events.map(e => [e.start, e.end, e.change])).toEqual([[10,12,14],[12,13,-7],[14,15,-12]])
  expect(events[0].peak).toBe(8)
  expect(events.filter(e => matchesDirection(e, 'in'))).toHaveLength(1)
  expect(events.filter(e => matchesDirection(e, 'out'))).toHaveLength(2)
  expect(events.filter(e => matchesDirection(e, 'all'))).toHaveLength(3)
})

test('minute close keeps original path indices and ignores a provisional spike', () => {
  const samples = series(baseline)
  const close = start + 660
  samples.push(point(close - 40, 70), point(close - 5, 17))
  expect(detectAnomalies(samples, defaults, close - 1)).toHaveLength(0)
  expect(detectAnomalies(samples, defaults, close)[0]).toMatchObject({
    start: 10, end: 12, change: 7, from: close - 60, to: close,
  })
  samples.push(point(close, 11))
  expect(detectAnomalies(samples, defaults, close)).toHaveLength(0)
})

test('skip stale quotes, gaps and the lunch boundary, including long reference windows', () => {
  const morning = series(baseline, start + 110 * 60)
  const samples = [...morning, ...series([100], afternoon)]
  expect(detectAnomalies(samples, { ...defaults, window: 120 }, Infinity)).toHaveLength(0)
  for (const seconds of [10, 20, 120]) {
    expect(detectAnomalies([...series(baseline), point(start + 600 + seconds, 99)], defaults, Infinity)).toHaveLength(0)
  }
})

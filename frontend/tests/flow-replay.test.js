import { expect, test } from 'bun:test'
import { buildReplay, replayFrame, replayTime } from '../src/app/flow-replay'
import { detectAnomalies, defaults } from '../src/app/flow-anomaly'

const day = '2026-12-14'
const at = time => Date.parse(day + 'T' + time + '+08:00') / 1000
const quote = (time, v) => [at(time), v, 2 * v, 3 * v, 4 * v, 5 * v]
const sector = (code, points) => ({ sector_code: code, sector_name: code, rank: 1, points })

test('skip lunch without showing the afternoon at 11:30, clamp both ends', () => {
  const track = buildReplay(day, [sector('A', [
    quote('09:29:00', 7), quote('11:29:59', 1), quote('11:30:00', 2),
    quote('12:20:00', 9), quote('13:00:00', 3), quote('13:00:01', 4),
  ])])
  expect(track.duration).toBe(3)
  expect(replayTime(track, -1)).toBe(at('11:29:59'))
  expect(replayTime(track, 1)).toBe(at('11:30:00'))
  expect(replayTime(track, 2)).toBe(at('13:00:00'))
  expect(replayTime(track, 200)).toBe(at('13:00:01'))
  expect(replayFrame(track, track.end).series[0].points.length).toBe(4)
})

test('seek backwards with sparse sectors, all five amounts follow the last known snapshot', () => {
  const track = buildReplay(day, [
    sector('A', [quote('13:05:00', 8), quote('13:08:00', -3)]),
    sector('B', [quote('13:07:00', 7)]), sector('C', []),
  ])
  expect(replayTime(track, 180)).toBe(at('13:08:00'))
  expect(replayFrame(track, track.end).latest.map(s => s.main_net)).toEqual([-3, 7])
  const early = replayFrame(track, replayTime(track, 60))
  expect(early.latest).toHaveLength(1)
  expect(early.latest[0]).toMatchObject({
    source_time: track.start, main_net: 8, super_large_net: 16, large_net: 24, mid_net: 32, small_net: 40,
  })
  expect(early.series.map(s => s.points.length)).toEqual([1, 0, 0])
  expect(replayFrame(track, track.end).latest).toHaveLength(2)
})

test('a spike is not confirmed before the replay clock reaches minute close', () => {
  const first = at('09:30:00')
  const data = Array.from({ length: 11 }, (_, i) => [i * 60, i, first + i * 60])
  data.push([657, 30, first + 657])
  expect(detectAnomalies(data, defaults, first + 659)).toHaveLength(0)
  expect(detectAnomalies(data, defaults, first + 660)).toHaveLength(1)
})

test('reject an empty or single-timestamp replay and ignore other days', () => {
  expect(() => buildReplay(day, [])).toThrow()
  expect(() => buildReplay(day, [sector('A', [
    quote('09:30:00', 1), [at('09:30:00') + 86400, 2, 0, 0, 0, 0],
  ])])).toThrow()
})

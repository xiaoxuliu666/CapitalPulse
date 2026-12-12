import { expect, test } from 'bun:test'
import { hitLine, sampleAt } from '../src/app/flow-hit'
import { tradingTimeOffset } from '../src/app/flow-format'

test('crossings include every overlapping sector, even between sparse observations', () => {
  const up = [{ x: 0, y: 100 }, { x: 100, y: 0 }]
  const cursor = { x: 50, y: 50 }
  const down = [{ x: 0, y: 0 }, { x: 100, y: 100 }]
  const hits = [up, up, down].map(points => hitLine(points, cursor))
  expect(hits.map(hit => hit.distance)).toEqual([0, 0, 0])
  expect(hits[0].marker).toEqual(cursor)
  expect(hitLine(up, { x: 60, y: 40 }).index).toBe(1)
})

test('pixel radius includes the boundary and excludes empty space beyond the endpoint', () => {
  const points = [{ x: 10, y: 5 }, { x: 20, y: 5 }]
  expect(hitLine(points, { x: 15, y: 13 }).distance).toBe(8)
  expect(hitLine(points, { x: 15, y: 14 })).toBeUndefined()
  expect(hitLine(points, { x: 29, y: 5 })).toBeUndefined()
  expect(hitLine([], { x: 0, y: 0 })).toBeUndefined()
  expect(hitLine(points.slice(0, 1), points[0]).index).toBe(0)
})

test('the lunch break can produce vertical segments or two equal samples', () => {
  const x = tradingTimeOffset(Date.parse('2026-12-11T11:30:00+08:00') / 1000)
  expect(x).toBe(7200)
  expect(tradingTimeOffset(Date.parse('2026-12-11T13:00:00+08:00') / 1000)).toBe(x)
  const points = [{ x, y: 10 }, { x, y: 10 }, { x, y: 80 }]
  expect(hitLine(points, { x, y: 60 }).index).toBe(2)
  expect(hitLine(points, { x: x + 4, y: 10 }).distance).toBe(4)
})

test('locked readings snap to the nearest recorded sample', () => {
  const points = [10, 20, 80].map(x => ({ x, y: 0 }))
  expect([-1, 12, 20, 48, 60, 90].map(x => sampleAt(points, x))).toEqual([0, 0, 1, 1, 2, 2])
})

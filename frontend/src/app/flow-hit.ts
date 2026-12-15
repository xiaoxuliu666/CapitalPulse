export type Position = { x: number; y: number }

// The time axis is monotonic, but 11:30 and 13:00 share an x coordinate.
function lowerBound(points: Position[], x: number) {
  let lo = 0
  let hi = points.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (points[mid].x < x) lo = mid + 1
    else hi = mid
  }
  return lo
}

export function sampleAt(points: Position[], x: number) {
  const i = lowerBound(points, x)
  if (!i) return 0
  if (i === points.length || x - points[i - 1].x < points[i].x - x) return i - 1
  return i
}

// Include both segments straddling the search window. A steep line can be
// under the cursor even when neither recorded sample is close to the cursor.
export function hitLine(points: Position[], cursor: Position, radius = 8) {
  const start = Math.max(0, lowerBound(points, cursor.x - radius) - 1)
  let closest: { distance: number; index: number; segment: number; marker: Position } | undefined
  for (let i = start; i < points.length && points[i].x <= cursor.x + radius; i++) {
    const a = points[i]
    const b = points[i + 1] ?? a
    const dx = b.x - a.x
    const dy = b.y - a.y
    const length2 = dx * dx + dy * dy
    const t = length2 ? Math.min(1, Math.max(0,
      ((cursor.x - a.x) * dx + (cursor.y - a.y) * dy) / length2,
    )) : 0
    const marker = { x: a.x + t * dx, y: a.y + t * dy }
    const distance = Math.hypot(cursor.x - marker.x, cursor.y - marker.y)
    if (distance <= radius && (!closest || distance < closest.distance)) {
      // Use the projection for picking only. Amounts always come from a real sample.
      closest = { distance, segment: i, index: t > 0.5 ? i + 1 : i, marker }
    }
  }
  return closest
}

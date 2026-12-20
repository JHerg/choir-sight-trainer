export const calibrationSeconds = 3

export function clickTimes(start: number) {
  return [start + 0.45, start + 1.1, start + 1.75, start + 2.4] as const
}

function median(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2
}

// Match one onset per click. A single early/late reaction must not set the offset.
export function estimateLatency(clicks: ReturnType<typeof clickTimes>, onsets: number[]) {
  const offsets: number[] = []
  for (const click of clicks) {
    const onset = onsets.find(t => t >= click - 0.08 && t <= click + 0.4)
    if (onset !== undefined) offsets.push((onset - click) * 1000)
  }
  if (offsets.length < 3) return null
  const center = median(offsets)
  const consistent = offsets.filter(ms => Math.abs(ms - center) <= 65)
  return consistent.length < 3 ? null : Math.max(0, Math.round(median(consistent)))
}

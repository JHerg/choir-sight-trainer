import type { Attack } from './scoringEngine'

function median(a: number, b: number, c: number) {
  return [a,b,c].sort((x,y)=>x-y)[1]!
}

// A sung phrase can cross many score boundaries. Keep the time-ordered observations
// separate from the detector's guesses about where a new syllable began.
export function singingWindows(sounds: Attack[]) {
  const frames = sounds.flatMap(sound => sound.pitch.map(p => ({...p,sound})))
  let cursor = 0

  return (start: number, length: number, left: number, interval: number | null) => {
    const from = start + Math.min(.150, length * .25)
    const until = start + length - Math.min(.080, length * .20)
    while (cursor < frames.length && frames[cursor]!.time < from) cursor++
    const first = cursor
    while (cursor < frames.length && frames[cursor]!.time < until) cursor++
    if (cursor - first < 2) return

    const initial = frames[first]!.sound
    const last = frames[cursor-1]!.sound
    // At the start of a phrase even a very early onset is measurable.
    let onset: number | null = interval === null || initial.start >= start-left ? initial.start : null
    if (onset === null && interval) {
      // Find the beginning of a sustained move, not the end of a glide. Compare
      // short medians on either side so one noisy frame cannot create an onset.
      const radius = Math.min(left, length/2)
      let i = first
      while (i>0 && frames[i-1]!.time >= start-radius) i--
      const direction = Math.sign(interval)
      for (i = Math.max(i,3); i+2<frames.length && frames[i]!.time<=start+radius; i++) {
        const before = median(frames[i-3]!.midi,frames[i-2]!.midi,frames[i-1]!.midi)
        const after = median(frames[i]!.midi,frames[i+1]!.midi,frames[i+2]!.midi)
        if (direction*(frames[i]!.midi-before) > .35 && direction*(after-before) > .65) {
          onset = frames[i]!.time
          break
        }
      }
    }
    // A held pitch without a measurable attack still has duration and intonation.
    const sound: Attack = {start:onset ?? start, end:last.end, pitch:frames.slice(first,cursor)}
    return { sound, onset }
  }
}

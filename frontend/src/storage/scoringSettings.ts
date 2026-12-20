import { get, set } from 'idb-keyval'
import { defaultStrictness, scoringLevels, type Strictness } from '../core/scoringEngine'

const key = 'choir-scoring-strictness-v1'

export async function readStrictness(): Promise<Strictness> {
  const saved = await get<Strictness>(key)
  return typeof saved === 'string' && Object.hasOwn(scoringLevels,saved) ? saved : defaultStrictness
}

export async function saveStrictness(level: Strictness) {
  await set(key,level)
}

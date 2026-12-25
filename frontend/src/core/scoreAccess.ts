import { musicTree, type XmlElement as Node } from './musicXmlParser'
import type { ScoreAnnotation } from './types'

const { parse, children, attr, build } = musicTree
const ACCESS_FIELD = 'chorraum-access'

function fieldText(node: Node): string {
  const inner = children([node], 'miscellaneous-field')
  return String(inner[0]?.['#text'] ?? '')
}

export function isScoreReadOnly(xml: string): boolean {
  try {
    const score = children(parse(xml), 'score-partwise')
    const idNode = score.find(n => n.identification)
    if (!idNode) return false
    const miscNode = children([idNode], 'identification').find(n => n.miscellaneous)
    if (!miscNode) return false
    const fields = children([miscNode], 'miscellaneous')
    const access = fields.find(n => 'miscellaneous-field' in n && attr(n, 'name') === ACCESS_FIELD)
    return !!access && fieldText(access).trim().toLowerCase() === 'readonly'
  } catch {
    return false
  }
}

export function setScoreReadOnly(xml: string, readOnly: boolean): string {
  const root = parse(xml)
  const score = children(root, 'score-partwise')
  if (!score.length) return xml
  const idIdx = score.findIndex(n => n.identification)

  if (readOnly) {
    let idChildren: Node[]
    if (idIdx >= 0) {
      idChildren = children([score[idIdx]!], 'identification')
    } else {
      idChildren = []
      const before = score.findIndex(n => 'part-list' in n || 'part' in n)
      score.splice(before < 0 ? score.length : before, 0, { identification: idChildren })
    }
    let miscChildren: Node[]
    const miscIdx = idChildren.findIndex(n => n.miscellaneous)
    if (miscIdx >= 0) {
      miscChildren = children([idChildren[miscIdx]!], 'miscellaneous')
    } else {
      miscChildren = []
      idChildren.push({ miscellaneous: miscChildren })
    }
    const entry: Node = {
      'miscellaneous-field': [{ '#text': 'readonly' }],
      ':@': { '@_name': ACCESS_FIELD },
    }
    const fieldIdx = miscChildren.findIndex(n => 'miscellaneous-field' in n && attr(n, 'name') === ACCESS_FIELD)
    if (fieldIdx >= 0) miscChildren.splice(fieldIdx, 1, entry)
    else miscChildren.push(entry)
    return build(root)
  }

  if (idIdx < 0) return xml
  const idChildren = children([score[idIdx]!], 'identification')
  const miscIdx = idChildren.findIndex(n => n.miscellaneous)
  if (miscIdx < 0) return xml
  const miscChildren = children([idChildren[miscIdx]!], 'miscellaneous')
  const beforeLen = miscChildren.length
  for (let i = miscChildren.length - 1; i >= 0; i--) {
    if ('miscellaneous-field' in miscChildren[i]! && attr(miscChildren[i], 'name') === ACCESS_FIELD) {
      miscChildren.splice(i, 1)
    }
  }
  if (miscChildren.length === beforeLen) return xml
  if (!miscChildren.length) idChildren.splice(miscIdx, 1)
  if (!idChildren.length) score.splice(idIdx, 1)
  return build(root)
}

export function normalizePieceTitle(title: string): string {
  return title.trim().replace(/\s+/g, ' ').toLocaleLowerCase('de')
}

export function findMatchingVersion<T extends { title: string, xml: string }>(
  candidates: readonly T[],
  title: string,
  xml: string,
): T | undefined {
  const key = normalizePieceTitle(title)
  if (!key) return undefined
  return candidates.find(c => c.xml !== xml && normalizePieceTitle(c.title) === key)
}

export function reconcileMarks(marks: readonly ScoreAnnotation[], measureCount: number) {
  const kept = marks
    .filter(m => Number.isInteger(m.measure) && m.measure >= 1 && m.measure <= measureCount)
    .map(m => ({ ...m }))
  return { kept, removedCount: marks.length - kept.length }
}

export function reconcileLoop(
  from: number,
  to: number | undefined,
  measureCount: number,
): { from: number, to?: number } {
  if (!Number.isInteger(measureCount) || measureCount < 1 || !Number.isInteger(from) || from < 1 || from > measureCount) {
    return { from: 1, to: undefined }
  }
  if (to === undefined || !Number.isInteger(to) || to < from) {
    return { from, to: undefined }
  }
  return { from, to: Math.min(to, measureCount) }
}

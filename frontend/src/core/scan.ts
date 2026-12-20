import type { OmrQualityReport } from './types'

export type Point = [number, number]
export type Corners = [Point, Point, Point, Point]
export const fullPage: Corners = [[0,0],[1,0],[1,1],[0,1]]

export function reorder<T>(pages: T[], from: number, to: number) {
  if (from < 0 || from >= pages.length || to < 0 || to >= pages.length) return pages
  const next = pages.slice()
  next.splice(to, 0, ...next.splice(from, 1))
  return next
}

// Inverse sampling from the unit square into a clockwise convex quadrilateral.
// A projective map keeps staff lines straight even when the camera was tilted.
export function perspective(corners: Corners) {
  corners.forEach(([x,y], i) => {
    const [u,v] = corners[(i+1)%4]!
    const [p,q] = corners[(i+2)%4]!
    if (!(x>=0 && x<=1 && y>=0 && y<=1 && (u-x)*(q-y)-(v-y)*(p-x) > .005))
      throw Error('Ziehe die vier Ecken um das Notenblatt.')
  })
  const [[x,y],[r,s],[t,u],[v,w]] = corners
  const dx = x-r+t-v, dy = y-s+u-w
  const det = (r-t)*(w-u)-(v-t)*(s-u)
  const g = (dx*(w-u)-dy*(v-t))/det, h = ((r-t)*dy-(s-u)*dx)/det
  const a = r*(1+g)-x, b = v*(1+h)-x, c = s*(1+g)-y, d = w*(1+h)-y
  return (i:number,j:number):Point => {
    const z = 1+g*i+h*j
    return [(x+a*i+b*j)/z, (y+c*i+d*j)/z]
  }
}

export function scanResult(data: {report: OmrQualityReport}, pageCount:number, measures:number) {
  const {report} = data
  const invalid = 'Die erkannten Seiten sind unvollständig. Bitte den Stapel prüfen.'
  if (!Array.isArray(report?.pages) || report.pages.length !== pageCount ||
      !Array.isArray(report.flaggedMeasures)) throw Error(invalid)
  let next = 1
  report.pages.forEach(({page,from,to},i) => {
    if (page !== i+1 || from !== next || !Number.isInteger(to) || to < from) throw Error(invalid)
    next = to+1
  })
  if (next !== measures+1) throw Error(invalid)
  for (const {page,pageMeasure,measure,reason} of report.flaggedMeasures) {
    const range = report.pages[page-1]
    if (!range || !Number.isInteger(measure) || measure < range.from || measure > range.to ||
        pageMeasure !== measure-range.from+1 || typeof reason !== 'string') throw Error(invalid)
  }
  return report
}

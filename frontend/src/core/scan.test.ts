import { describe, expect, it } from 'vitest'
import { fullPage, perspective, reorder, scanResult, type Corners } from './scan'

describe('Notenscan', () => {
  it('bildet die vier Ecken und die Flucht eines schrägen Blatts ab', () => {
    const corners: Corners = [[.2,0],[.8,0],[1,1],[0,1]]
    const map = perspective(corners)
    fullPage.forEach(([u,v], i) => {
      const [x,y] = map(u,v)
      expect(x).toBeCloseTo(corners[i]![0])
      expect(y).toBeCloseTo(corners[i]![1])
    })
    expect(map(.5,.5)[1]).toBeCloseTo(.375)
    expect(perspective(fullPage)(.4,.7)).toEqual([.4,.7])
  })
  it('verhindert gekreuzte und zusammengefallene Ecken', () => {
    expect(()=>perspective([[0,0],[1,1],[0,1],[1,0]])).toThrow()
    expect(()=>perspective([[0,0],[0,0],[1,1],[0,1]])).toThrow()
  })
  it('bewahrt die bestätigte Reihenfolge auch beim Verschieben an den Rand', () => {
    const pages = ['A','B','C']
    expect(reorder(pages,2,0)).toEqual(['C','A','B'])
    expect(reorder(pages,0,-1)).toEqual(pages)
    expect(pages).toEqual(['A','B','C'])
  })
  it('prüft vor dem Speichern die Seiten und die fortlaufenden Takte', () => {
    const report = {sourceFilename:'Buch',manuallyVerified:false,
      pages:[{page:1,from:1,to:2},{page:2,from:3,to:3}],
      flaggedMeasures:[{page:2,measure:3,pageMeasure:1,reason:'Schlüssel prüfen'}]}
    const data = {musicXml:'<score-partwise/>',report}
    expect(scanResult(data,2,3)).toEqual(report)
    expect(()=>scanResult(data,3,3)).toThrow()
    expect(()=>scanResult(data,2,4)).toThrow()
    report.flaggedMeasures[0]!.page = 1
    expect(()=>scanResult(data,2,3)).toThrow()
  })
})

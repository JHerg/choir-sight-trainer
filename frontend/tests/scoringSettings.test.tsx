import { readFileSync } from 'node:fs'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { get, set } from 'idb-keyval'
import { decodeScore } from '../src/core/musicXmlParser'
import { Reader } from '../src/ui/Reader'
import { readStrictness } from '../src/storage/scoringSettings'

vi.mock('idb-keyval', () => ({ get:vi.fn(), set:vi.fn() }))
vi.mock('../src/ui/ScoreView', () => ({ ScoreView: () => null }))

const piece = {
  title:'Punktierter Tanz', builtIn:true,
  xml:decodeScore(readFileSync('public/exercises/6-C.mxl')),
}

describe('Bewertungsstrenge im Trainingsmenü', () => {
  it('startet mit Chor, speichert die Auswahl separat und lädt sie beim nächsten Öffnen', async () => {
    const data = new Map<IDBValidKey,unknown>()
    vi.mocked(get).mockImplementation(async key => data.get(key))
    vi.mocked(set).mockImplementation(async (key,value) => { data.set(key,value) })
    const user = userEvent.setup()
    async function open(firstVisit=false) {
      const view = render(<Reader piece={piece} back={vi.fn()}/>)
      expect(screen.queryByLabelText('Bewertungsstrenge')).toBeNull()
      await user.click(await screen.findByLabelText('Lesetraining einstellen'))
      if (firstVisit) {
        expect(screen.queryByLabelText('Bewertungsstrenge')).toBeNull()
        await user.selectOptions(screen.getByLabelText('Training'),'Singen mit Bewertung')
      } else expect(screen.getByDisplayValue('Singen mit Bewertung')).toBeTruthy()
      return view
    }
    const first = await open(true)
    expect(screen.getByDisplayValue('Chor')).toBeTruthy()
    await user.selectOptions(screen.getByLabelText('Bewertungsstrenge'),'Locker')
    expect(await readStrictness()).toBe('relaxed')
    await user.selectOptions(screen.getByLabelText('Bewertungsstrenge'),'Präzise')
    first.unmount()
    await open()
    expect(screen.getByDisplayValue('Präzise')).toBeTruthy()
    expect(data.get('choir-scoring-strictness-v1')).toBe('precise')
    expect(data.get('choir-reader-v1')).toMatchObject({mode:'sing'})
    await user.selectOptions(screen.getByLabelText('Training'),'Rhythmus · Ta')
    expect(screen.getByDisplayValue('Präzise')).toBeTruthy()
    await user.selectOptions(screen.getByLabelText('Training'),'Klavier anhören')
    expect(screen.queryByLabelText('Bewertungsstrenge')).toBeNull()
  })

  it('verwendet bei einem ungültigen Speicherwert Chor', async () => {
    vi.mocked(get).mockResolvedValueOnce('unknown')
    expect(await readStrictness()).toBe('choir')
  })
})

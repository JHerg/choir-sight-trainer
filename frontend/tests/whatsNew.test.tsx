import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import pkg from '../package.json'
import { VoiceCheck } from '../src/ui/VoiceCheck'
import { APP_VERSION, RELEASES } from '../src/ui/whatsNew'

vi.mock('idb-keyval',()=>({entries:vi.fn(async()=>[]),get:vi.fn(async()=>undefined),set:vi.fn(async()=>{})}))

afterEach(()=>{
  cleanup()
})

it('hält Versionsdaten vollständig, nicht leer und synchron mit package.json',()=>{
  expect(RELEASES.length).toBeGreaterThanOrEqual(4)
  expect(APP_VERSION).toBe(RELEASES[0]!.version)
  expect(APP_VERSION).toBe(pkg.version)
  for (const release of RELEASES) {
    expect(release.version).toMatch(/^\d+\.\d+\.\d+$/)
    expect(release.date).toMatch(/^(Januar|Februar|März|April|Mai|Juni|Juli|August|September|Oktober|November|Dezember) \d{4}$/)
    expect(release.title.trim().length).toBeGreaterThan(0)
    expect(release.items.length).toBeGreaterThanOrEqual(2)
    for (const item of release.items) {
      expect(item.trim().length).toBeGreaterThan(0)
    }
  }
})

it('zeigt die App-Version auf der Startseite und öffnet sowie schließt „Was ist neu?“ per Klick',async()=>{
  const user=userEvent.setup()
  render(<VoiceCheck openLibrary={vi.fn()} alreadyAwake={false}/>)

  expect(screen.getByText('Version '+APP_VERSION)).toBeTruthy()
  const trigger=screen.getByRole('button',{name:'Was ist neu in Version '+APP_VERSION})
  expect(trigger.textContent).toBe('Was ist neu?')

  // Historie ist initial nicht geöffnet (kein automatisches Pop-up)
  expect(screen.queryByText('Export mit Schreibschutz & neue Fassungen')).toBeNull()

  await user.click(trigger)
  expect(await screen.findByRole('heading',{name:'Was ist neu?'})).toBeTruthy()
  expect(screen.getByText('Optionale Zählhilfe am Notenpult & klarerer Editor')).toBeTruthy()
  expect(screen.getByText('Aufgeräumte Bibliothek in drei klaren Reitern')).toBeTruthy()
  expect(screen.getByText('Schneller zum Auftritt & besser lesbar am Notenpult')).toBeTruthy()
  expect(screen.getByText('Hilfe drucken & als PDF sichern')).toBeTruthy()
  expect(screen.getByText('Bebilderte Hilfe & Schritt-für-Schritt-Rezept')).toBeTruthy()
  expect(screen.getByText('1. und 2. Haus (Wiederholungsklammern)')).toBeTruthy()
  expect(screen.getByText('Schlüsselwechsel & ganze Abschnitte kopieren')).toBeTruthy()
  expect(screen.getByText('Stempel & Notizen direkt an der Note')).toBeTruthy()
  expect(screen.getByText('Schnelleinstieg & Handbuch in der App')).toBeTruthy()
  expect(screen.getByText('Fehlerbehebungen & Feinschliff')).toBeTruthy()
  expect(screen.getByText('Strophen hintereinander lesen')).toBeTruthy()
  expect(screen.getByText('Auftrittsmappen & Teilen im Chor')).toBeTruthy()
  expect(screen.getByText('Strophen filtern & Takte wiederholen')).toBeTruthy()
  expect(screen.getByText('Feinschliff & Glas-Optik')).toBeTruthy()
  expect(screen.getByText('Notengröße für Pult & Druck')).toBeTruthy()
  expect(screen.getByText('Aufgeräumter Probenraum')).toBeTruthy()
  expect(screen.getByText('Töne anstimmen im Probenraum')).toBeTruthy()
  expect(screen.getByText('Klarere Noten & ruhigeres Anhören')).toBeTruthy()
  expect(screen.getByText('Audio zum Üben exportieren')).toBeTruthy()
  expect(screen.getByText('Tonart, Taktart & Schlüssel anpassen')).toBeTruthy()
  expect(screen.getByText('Takte kopieren & einfügen')).toBeTruthy()
  expect(screen.getByText('Export mit Schreibschutz & neue Fassungen')).toBeTruthy()
  expect(screen.getByText('Bibliothek & Vorhören im Editor')).toBeTruthy()
  expect(screen.getByText('Editor-Komfort & Update-Hinweis')).toBeTruthy()
  expect(screen.getByText('Mehr Möglichkeiten beim Notenschreiben')).toBeTruthy()

  await user.click(screen.getByRole('button',{name:'Schließen'}))
  expect(screen.queryByRole('heading',{name:'Was ist neu?'})).toBeNull()
})

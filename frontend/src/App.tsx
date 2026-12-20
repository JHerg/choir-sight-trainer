import { useEffect, useState } from 'react'
import { ArrowLeft, ArrowRight, LibraryBig, Moon, Music2, SlidersHorizontal, Sun } from 'lucide-react'
import { BottomSheet } from './ui/BottomSheet'
import { ScoreIllustration } from './ui/ScoreIllustration'
import { useScreenWakeLock } from './ui/useScreenWakeLock'
import { useStandLayout } from './ui/useStandLayout'

const pages = [
  { title: 'Probenraum', icon: Music2 },
  { title: 'Bibliothek', icon: LibraryBig },
] as const

type Page = (typeof pages)[number]['title']
type Theme = 'light' | 'dark'

function readTheme(): Theme {
  try {
    return localStorage.getItem('theme') === 'dark' ? 'dark' : 'light'
  } catch {
    return 'light'
  }
}

export default function App() {
  const [page, setPage] = useState<Page>('Probenraum')
  const [theme, setTheme] = useState(readTheme)
  const [keepAwake, setKeepAwake] = useState(false)
  const stand = useStandLayout()
  const inRoom = page === 'Probenraum'
  const unavailable = useScreenWakeLock(keepAwake && inRoom)
  const dark = theme === 'dark'

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    const background = getComputedStyle(document.documentElement).getPropertyValue('--bg-canvas')
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', background.trim())
    try {
      localStorage.setItem('theme', theme)
    } catch {
      // The theme still works for the open page if storage is disabled.
    }
  }, [theme])

  const navigation = (
    <nav aria-label="Hauptnavigation">
      {pages.map(({ title, icon: Icon }) => (
        <button key={title} aria-current={page === title ? 'page' : undefined}
          onClick={() => setPage(title)}>
          <Icon size={21} />{title}
        </button>
      ))}
    </nav>
  )

  const settings = (
    <BottomSheet title="Einstellungen" trigger={
      <button className="icon-button" aria-label="Einstellungen"><SlidersHorizontal /></button>
    }>
      <fieldset className="my-6">
        <legend className="mb-2 font-medium">Darstellung</legend>
        <div className="flex gap-2">
          {(['light', 'dark'] as const).map(value => (
            <button key={value} className="theme-option" aria-pressed={theme === value}
              onClick={() => setTheme(value)}>
              {value === 'light' ? <Sun /> : <Moon />}
              {value === 'light' ? 'Notenpapier' : 'Probenraum'}
            </button>
          ))}
        </div>
      </fieldset>
      <button className="wake-row" role="switch" aria-checked={keepAwake}
        onClick={() => setKeepAwake(!keepAwake)}>
        <span>Display im Probenraum wach halten</span>
        <span className="switch" />
      </button>
      {unavailable && <p role="status">Das Gerät kann das Display gerade nicht wach halten.</p>}
    </BottomSheet>
  )

  return (
    <div className={stand ? 'shell stand' : 'shell'}>
      <header>
        <div className="header-inner">
          <div className="brand font-editorial">
            <img src="/icons/chorraum.svg" alt="" width="40" height="40" />
            Chorraum
          </div>
          {navigation}
          <div className="tools flex items-center gap-2">
            <button className="icon-button" aria-label={dark ? 'Heller Modus' : 'Dunkler Modus'}
              onClick={() => setTheme(dark ? 'light' : 'dark')}>
              {dark ? <Sun /> : <Moon />}
            </button>
            {settings}
          </div>
        </div>
      </header>
      <main>
        {inRoom ? <ScoreIllustration /> : <LibraryBig className="empty-library" aria-hidden="true" />}
        <div className="intro" aria-live="polite">
          <h1 className="font-editorial">{inRoom ? 'Dein Probenraum' : 'Deine Bibliothek'}</h1>
          <p>{inRoom ? 'Wähle ein Stück aus der Bibliothek, um zu beginnen.' : 'Hier sind noch keine Partituren abgelegt.'}</p>
        </div>
        <button className="primary" onClick={() => setPage(inRoom ? 'Bibliothek' : 'Probenraum')}>
          {inRoom ? <>Bibliothek öffnen <ArrowRight size={20} /></> : <><ArrowLeft size={20} /> Zum Probenraum</>}
        </button>
      </main>
    </div>
  )
}

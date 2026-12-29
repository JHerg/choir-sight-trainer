import { useEffect, useState, type CSSProperties } from 'react'
import { ChevronRight, LibraryBig, Moon, Music2, SlidersHorizontal, Sun } from 'lucide-react'
import { Library } from './ui/Library'
import { BottomSheet } from './ui/BottomSheet'
import { HelpDialog } from './ui/HelpDialog'
import { VoiceCheck } from './ui/VoiceCheck'
import { useScreenWakeLock } from './ui/useScreenWakeLock'
import { useStandLayout } from './ui/useStandLayout'
import { awakeStore, cachedTheme, themeStore } from './storage/preferences'
import { usePreference } from './ui/usePreference'
import { useConductorTools } from './ui/useConductorTools'
import { usePwaUpdate } from './ui/usePwaUpdate'
import { UpdateBanner } from './ui/UpdateBanner'

const pages = [
  { title: 'Probenraum', icon: Music2 },
  { title: 'Bibliothek', icon: LibraryBig },
] as const

type Page = (typeof pages)[number]['title']

export default function App() {
  const [page, setPage] = useState<Page>('Probenraum')
  const [libraryTab, setLibraryTab] = useState<'pieces' | 'setlists' | 'exercises'>('pieces')
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [helpOpen, setHelpOpen] = useState(false)
  const [initialTheme]=useState(cachedTheme)
  const {value:theme,save:setTheme}=usePreference(themeStore,initialTheme)
  const {value:keepAwake,save:setKeepAwake}=usePreference(awakeStore,false)
  const {enabled:conductorTools,setEnabled:setConductorTools}=useConductorTools()
  const stand = useStandLayout()
  const pwaUpdate = usePwaUpdate()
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

  const navStyle = { '--pill-index': page === 'Probenraum' ? 0 : 1, '--pill-count': pages.length } as CSSProperties
  const navigation = (
    <nav aria-label="Hauptnavigation" style={navStyle}>
      {pages.map(({ title, icon: Icon }) => (
        <button key={title} aria-current={page === title ? 'page' : undefined}
          onClick={() => {
            if (title === 'Bibliothek') setLibraryTab('pieces')
            setPage(title)
          }}>
          <Icon size={21} />{title}
        </button>
      ))}
    </nav>
  )

  const settings = (
    <BottomSheet title="Einstellungen" open={settingsOpen} onOpenChange={setSettingsOpen} trigger={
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
      <button type="button" className="wake-row wake-row-rich" role="switch" aria-checked={conductorTools}
        onClick={() => setConductorTools(!conductorTools)}>
        <span className="wake-row-copy">
          <span className="wake-row-title">Chorleitungs-Werkzeuge</span>
          <span className="wake-row-sub">Zusätzliche Hilfen für die Probenleitung (Stimmumfang, Anfangsakkord, Tempo tippen) – zum normalen Mitsingen nicht nötig.</span>
        </span>
        <span className="switch" />
      </button>
      <button type="button" className="wake-row" onClick={() => { setSettingsOpen(false); setHelpOpen(true) }}>
        <span>Hilfe &amp; Handbuch</span>
        <ChevronRight size={18} aria-hidden="true" />
      </button>
    </BottomSheet>
  )

  return (
    <div className={stand ? 'shell stand' : 'shell'}>
      <header>
        <div className="header-inner">
          <div className="brand font-editorial">
            <img src={import.meta.env.BASE_URL+'icons/chorraum.svg'} alt="" width="40" height="40" />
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
      <UpdateBanner visible={pwaUpdate.visible} updating={pwaUpdate.updating}
        onUpdate={pwaUpdate.update} onDismiss={pwaUpdate.dismiss} />
      {inRoom ? (
        <VoiceCheck
          openLibrary={tab => {
            setLibraryTab(tab ?? 'pieces')
            setPage('Bibliothek')
          }}
          openHelp={() => setHelpOpen(true)}
          alreadyAwake={keepAwake}
        />
      ) : (
        <Library initialTab={libraryTab} back={() => setPage('Probenraum')} />
      )}
      <HelpDialog open={helpOpen} onOpenChange={setHelpOpen} />
    </div>
  )
}

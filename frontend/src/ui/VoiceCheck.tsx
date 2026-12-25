import { useEffect, useState } from 'react'
import { ArrowLeft, AudioLines, ChevronDown, ChevronRight, Headphones, LibraryBig, Mic, Music2, Piano, Play, Square } from 'lucide-react'
import { entries } from 'idb-keyval'
import evening from '../abend.musicxml?raw'
import { isDraft } from '../core/editor'
import { editablePiece, type Piece } from '../storage/pieces'
import { readLastPieceId, saveLastPieceId } from '../storage/preferences'
import { BottomSheet } from './BottomSheet'
import { HelpDialog } from './HelpDialog'
import { MiniStaff } from './MiniStaff'
import { Draft } from './NewSheet'
import { NoteName } from './NoteName'
import { PitchPipe } from './PitchPipe'
import { Practice } from './Practice'
import { Reader } from './Reader'
import { ScoreIllustration } from './ScoreIllustration'
import { useVoiceCheck } from './useVoiceCheck'
import { useScreenWakeLock } from './useScreenWakeLock'
import { APP_VERSION, RELEASES } from './whatsNew'
import './voice.css'

const labels = { bass: 'Bass', tenor: 'Tenor', alto: 'Alt', soprano: 'Sopran' }
const defaultPiece: Piece = { id: 'demo:abend', title: 'Abend am Fluss', xml: evening, builtIn: false }

interface Props {
  openLibrary: () => void
  openHelp?: () => void
  alreadyAwake: boolean
}

export function VoiceCheck({ openLibrary, openHelp, alreadyAwake }: Props) {
  const { mic, note, error, profile, raw, beat, failed, settings, sessionOnly, start, stop, select } = useVoiceCheck()
  const active = mic !== 'off'
  const busy = mic === 'starting' || mic === 'calibrating'
  const voice = labels[settings.voice]
  const [practice, setPractice] = useState(false)
  const [pitchPipe, setPitchPipe] = useState(false)
  const [featured, setFeatured] = useState<Piece>(defaultPiece)
  const [hasLastPiece, setHasLastPiece] = useState(false)
  const [opened, setOpened] = useState<Piece>()
  const [localHelpOpen, setLocalHelpOpen] = useState(false)
  useScreenWakeLock(active && !alreadyAwake)

  useEffect(() => {
    let closed = false
    const lastId = readLastPieceId()
    if (!lastId) return
    if (lastId === defaultPiece.id) {
      setHasLastPiece(true)
      return
    }
    void Promise.resolve().then(() => entries<string, Piece>()).then(items => {
      if (closed) return
      const found = items.find(([id]) => String(id) === lastId)
      if (found) {
        setFeatured({ ...found[1], id: String(found[0]) })
        setHasLastPiece(true)
      }
    }).catch(() => {})
    return () => { closed = true }
  }, [])

  if (opened && editablePiece(opened) && isDraft(opened.xml)) {
    return <Draft piece={opened} updated={next => { setFeatured(next); setOpened(next) }} back={() => setOpened(undefined)} />
  }
  if (opened) {
    return <Reader piece={opened} updated={next => { setFeatured(next); setOpened(next) }} back={() => setOpened(undefined)} />
  }
  if (practice) return <Practice voice={settings.voice} select={select}
    back={() => setPractice(false)} alreadyAwake={alreadyAwake} />
  if (pitchPipe) return <PitchPipe voice={settings.voice}
    back={() => setPitchPipe(false)} alreadyAwake={alreadyAwake} />

  const voiceSheet = (
    <BottomSheet title="Stimme & Klang" trigger={
      <button type="button" className="voice-choice" aria-label={'Stimmlage ändern, aktuell ' + voice}>
        {voice}<ChevronDown size={17} />
      </button>
    }>
      <fieldset className="voice-options" disabled={busy}>
        <legend>Stimmlage</legend>
        <div>
          {(['bass', 'tenor', 'alto', 'soprano'] as const).map(role => (
            <button key={role} type="button" aria-pressed={settings.voice === role}
              onClick={() => select(role)}>{labels[role]}</button>
          ))}
        </div>
      </fieldset>
      <section className="clap-panel">
        <h3><Headphones size={20} />Klatsch-Kalibrierung</h3>
        <p>Setze Kopfhörer auf und klatsche bei jedem der vier Klicks einmal mit.</p>
        <button type="button" className="primary" disabled={busy} onClick={() => void start(true)}>
          {mic === 'calibrating' ? 'Klatschen · ' + beat + ' von 4'
            : mic === 'starting' ? 'Mikrofon wird aktiviert'
            : 'Kalibrieren · 3 Sekunden'}
        </button>
        <div role="status">
          {error || (busy ? '' : failed ? 'Zu wenige gleichmäßige Einsätze. Bitte versuche es erneut.'
            : settings.offset !== undefined ? 'Kalibrierung übernommen.' : '')}
        </div>
        {sessionOnly && <p>Deine Einstellungen gelten nur für diese Sitzung.</p>}
      </section>
      <details className="diagnostics">
        <summary>Audio-Diagnose</summary>
        <dl>
          <dt>Verzögerung</dt><dd>{profile.calibratedLatencyMs} ms{settings.offset === undefined && ' (Standard)'}</dd>
          <dt>Messfenster</dt><dd>{profile.workletBufferSize} Samples</dd>
          <dt>Frequenz</dt><dd>{raw?.frequencyHz ? raw.frequencyHz.toFixed(1) + ' Hz' : '–'}</dd>
          <dt>Klarheit</dt><dd>{raw?.clarity.toFixed(2) ?? '–'}</dd>
          <dt>Pegel (RMS)</dt><dd>{raw?.rmsVolume.toFixed(3) ?? '–'}</dd>
        </dl>
      </details>
      {active && <button type="button" className="stop-in-sheet" onClick={stop}>Mikrofon stoppen</button>}
    </BottomSheet>
  )

  if (active) {
    const statusText = {
      starting: 'Mikrofon wird aktiviert',
      listening: note ? 'Mikrofon aktiv' : 'Sing einen Ton',
      calibrating: 'Klatsche im Takt',
    }[mic]
    return (
      <main className="voice-check voice-check-active" data-mic={mic}>
        <div className="tool-head">
          <button type="button" className="icon-button" aria-label="Zurück zum Probenraum" onClick={stop}>
            <ArrowLeft />
          </button>
          <h1 className="font-editorial">{mic === 'calibrating' ? 'Kalibrieren' : 'Ton prüfen'}</h1>
          {voiceSheet}
        </div>
        {mic === 'listening' ? (
          <div className="pitch-display">
            <div className="note-disc" aria-hidden="true">
              {note ? <NoteName note={note} /> : <Music2 />}
            </div>
            <MiniStaff note={note} voice={settings.voice} />
          </div>
        ) : (
          <div className="note-disc" aria-hidden="true">
            {mic === 'calibrating' ? beat || <Headphones /> : <Music2 />}
          </div>
        )}
        <div className="intro">
          <p className="mic-status" aria-live="polite">
            {mic === 'listening' && <Mic size={18} aria-hidden="true" />}
            <span>{statusText}</span>
            {note && <span className="sr-only"> · Ton erkannt {note}</span>}
          </p>
          {error ? <p role="alert">{error}</p> : mic !== 'listening' && (
            <p>{mic === 'starting' ? 'Bitte erlaube den Mikrofonzugriff.'
              : 'Bei jedem der vier Klicks einmal klatschen.'}</p>
          )}
        </div>
        <div className="voice-actions">
          <button type="button" className="primary voice-stop" onClick={stop}>
            <Square size={18} fill="currentColor" />{mic === 'starting' ? 'Abbrechen' : 'Stoppen'}
          </button>
        </div>
      </main>
    )
  }

  return (
    <main className="voice-check room-home" data-mic="off">
      <div className="room-hero">
        <div className="room-hero-copy">
          <div className="room-head-row">
            <h1 className="font-editorial">Dein Probenraum</h1>
            {voiceSheet}
          </div>
          <p className="room-lead">Wähle deine Stimme und starte direkt ins Stück oder in deine Werkzeuge.</p>
        </div>
        <div className="room-hero-art">
          <ScoreIllustration />
        </div>
      </div>

      <section className="room-section" aria-labelledby="room-continue-label">
        <div className="room-section-head">
          <span id="room-continue-label" className="room-section-label">Weiterüben</span>
          <button type="button" className="room-library-btn" aria-label="Alle Stücke in der Bibliothek" onClick={openLibrary}>
            <span>Alle Stücke</span>
            <ChevronRight size={16} aria-hidden="true" />
          </button>
        </div>
        <div className="continue-card">
          <div className="continue-meta">
            <strong className="continue-title">{featured.title}</strong>
            <span className="continue-sub">{hasLastPiece ? 'Zuletzt geöffnet · ' + voice : 'Startstück · ' + voice}</span>
          </div>
          <button type="button" className="primary continue-play" aria-label={featured.title + ' üben'} onClick={() => {
            if (featured.id) saveLastPieceId(featured.id)
            setHasLastPiece(true)
            setOpened(featured)
          }}>
            <Play size={16} fill="currentColor" /><span>Üben</span>
          </button>
        </div>
      </section>

      <section className="room-section" aria-labelledby="room-tools-label">
        <div className="room-section-head">
          <span id="room-tools-label" className="room-section-label">Werkzeuge</span>
        </div>
        <div className="tool-grid">
          <button type="button" className="tool-card" aria-label="Anstimmen" aria-describedby="tool-desc-pipe"
            onClick={() => setPitchPipe(true)}>
            <span className="tool-icon" aria-hidden="true"><Piano size={20} /></span>
            <span className="tool-body">
              <strong className="tool-title">Anstimmen</strong>
              <span id="tool-desc-pipe" className="tool-sub">Ton &amp; Dreiklang vorgeben</span>
            </span>
            <ChevronRight className="tool-arrow" size={18} aria-hidden="true" />
          </button>

          <button type="button" className="tool-card" aria-label="Einsingen" aria-describedby="tool-desc-practice"
            onClick={() => setPractice(true)}>
            <span className="tool-icon" aria-hidden="true"><AudioLines size={20} /></span>
            <span className="tool-body">
              <strong className="tool-title">Einsingen</strong>
              <span id="tool-desc-practice" className="tool-sub">2 Min. Stimme aufwärmen</span>
            </span>
            <ChevronRight className="tool-arrow" size={18} aria-hidden="true" />
          </button>

          <button type="button" className="tool-card" aria-label="Ton prüfen" aria-describedby="tool-desc-check"
            onClick={() => void start()}>
            <span className="tool-icon" aria-hidden="true"><Mic size={20} /></span>
            <span className="tool-body">
              <strong className="tool-title">Ton prüfen</strong>
              <span id="tool-desc-check" className="tool-sub">Gesungenen Ton live sehen</span>
            </span>
            <ChevronRight className="tool-arrow" size={18} aria-hidden="true" />
          </button>
        </div>
      </section>

      {error && <p role="alert" className="room-error">{error}</p>}

      <div className="version-footer">
        <span>Version {APP_VERSION}</span>
        <span aria-hidden="true">·</span>
        <button type="button" className="whats-new-trigger" aria-label="Hilfe und Handbuch öffnen"
          onClick={() => (openHelp ? openHelp() : setLocalHelpOpen(true))}>
          Hilfe
        </button>
        <span aria-hidden="true">·</span>
        <BottomSheet title="Was ist neu?" trigger={
          <button type="button" className="whats-new-trigger" aria-label={'Was ist neu in Version ' + APP_VERSION}>
            Was ist neu?
          </button>
        }>
          <div className="whats-new-list">
            {RELEASES.map(release => (
              <section className="release-card" key={release.version}>
                <div className="release-meta">
                  <span className="release-version">Version {release.version}</span>
                  <time>{release.date}</time>
                </div>
                <h3>{release.title}</h3>
                <ul>
                  {release.items.map(item => <li key={item}>{item}</li>)}
                </ul>
              </section>
            ))}
          </div>
        </BottomSheet>
        {!openHelp && <HelpDialog open={localHelpOpen} onOpenChange={setLocalHelpOpen} />}
      </div>

      <button type="button" className="icon-button library-link" onClick={openLibrary} aria-label="Bibliothek öffnen">
        <LibraryBig />
      </button>
    </main>
  )
}

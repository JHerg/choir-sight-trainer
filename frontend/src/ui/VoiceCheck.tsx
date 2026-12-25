import { useEffect, useState } from 'react'
import { ChevronDown, Headphones, LibraryBig, Mic, Music2, Piano, Play, Square, Volume2 } from 'lucide-react'
import { entries } from 'idb-keyval'
import evening from '../abend.musicxml?raw'
import { isDraft } from '../core/editor'
import { editablePiece, type Piece } from '../storage/pieces'
import { readLastPieceId, saveLastPieceId } from '../storage/preferences'
import { BottomSheet } from './BottomSheet'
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
  alreadyAwake: boolean
}

export function VoiceCheck({ openLibrary, alreadyAwake }: Props) {
  const { mic, note, error, profile, raw, beat, failed, settings, sessionOnly, start, stop, select } = useVoiceCheck()
  const active = mic !== 'off'
  const busy = mic === 'starting' || mic === 'calibrating'
  const voice = labels[settings.voice]
  const [practice, setPractice] = useState(false)
  const [pitchPipe, setPitchPipe] = useState(false)
  const [featured, setFeatured] = useState<Piece>(defaultPiece)
  const [opened, setOpened] = useState<Piece>()
  useScreenWakeLock(active && !alreadyAwake)

  useEffect(() => {
    let closed = false
    const lastId = readLastPieceId()
    if (!lastId || lastId === defaultPiece.id) return
    void Promise.resolve().then(() => entries<string, Piece>()).then(items => {
      if (closed) return
      const found = items.find(([id]) => String(id) === lastId)
      if (found) setFeatured({ ...found[1], id: String(found[0]) })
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

  const title = {
    off: 'Dein Probenraum',
    starting: 'Mikrofon wird aktiviert',
    listening: note ? 'Mikrofon aktiv' : 'Sing einen Ton',
    calibrating: 'Klatsche im Takt',
  }[mic]

  return (
    <main className="voice-check" data-mic={mic}>
      {!active ? <ScoreIllustration /> : mic === 'listening' ? (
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
        <h1 aria-live="polite">
          {mic === 'listening' && <Mic size={18} aria-hidden="true" />}
          {title}
          {note && <span className="sr-only"> · Ton erkannt {note}</span>}
        </h1>
        {error ? <p role="alert">{error}</p> : mic !== 'listening' && (
          <p>{!active ? 'Wähle deine Stimme und starte direkt in dein Stück.'
            : mic === 'starting' ? 'Bitte erlaube den Mikrofonzugriff.'
            : 'Bei jedem der vier Klicks einmal klatschen.'}</p>
        )}
      </div>
      <div className="voice-actions">
        <div className="voice-buttons">
          <BottomSheet title="Stimme & Klang" trigger={
            <button className="voice-choice" aria-label={'Stimmlage ändern, aktuell ' + voice}>
              {voice}<ChevronDown size={18} />
            </button>
          }>
            <fieldset className="voice-options" disabled={busy}>
              <legend>Stimmlage</legend>
              <div>
                {(['bass', 'tenor', 'alto', 'soprano'] as const).map(role => (
                  <button key={role} aria-pressed={settings.voice === role}
                    onClick={() => select(role)}>{labels[role]}</button>
                ))}
              </div>
            </fieldset>
            <section className="clap-panel">
              <h3><Headphones size={20} />Klatsch-Kalibrierung</h3>
              <p>Setze Kopfhörer auf und klatsche bei jedem der vier Klicks einmal mit.</p>
              <button className="primary" disabled={busy} onClick={() => void start(true)}>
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
            {active && <button className="stop-in-sheet" onClick={stop}>Mikrofon stoppen</button>}
          </BottomSheet>
          {active ? (
            <button className="primary" onClick={stop}>
              <Square size={18} fill="currentColor" />{mic === 'starting' ? 'Abbrechen' : 'Stoppen'}
            </button>
          ) : (
            <button className="primary start-piece" onClick={() => {
              if (featured.id) saveLastPieceId(featured.id)
              setOpened(featured)
            }}>
              <Play size={18} fill="currentColor" /><span>{featured.title} üben</span>
            </button>
          )}
        </div>
        {!active && (
          <div className="voice-secondary">
            <button className="secondary-action" onClick={() => void start()}>
              <Mic size={18} />Ton prüfen
            </button>
            <button className="secondary-action" onClick={() => setPractice(true)}>
              <Piano size={18} />Einsingen
            </button>
            <button className="secondary-action" onClick={() => setPitchPipe(true)}>
              <Volume2 size={18} />Anstimmen
            </button>
          </div>
        )}
        {!active && (
          <div className="version-footer">
            <span>Version {APP_VERSION}</span>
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
          </div>
        )}
        {!active && (
          <button className="icon-button library-link" onClick={openLibrary} aria-label="Bibliothek öffnen">
            <LibraryBig />
          </button>
        )}
      </div>
    </main>
  )
}

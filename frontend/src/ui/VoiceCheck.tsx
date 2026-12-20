import { useState } from 'react'
import { ChevronDown, Headphones, LibraryBig, Mic, Music2, Piano, Square } from 'lucide-react'
import { BottomSheet } from './BottomSheet'
import { MiniStaff } from './MiniStaff'
import { NoteName } from './NoteName'
import { Practice } from './Practice'
import { ScoreIllustration } from './ScoreIllustration'
import { useVoiceCheck } from './useVoiceCheck'
import { useScreenWakeLock } from './useScreenWakeLock'
import './voice.css'

const labels = { bass: 'Bass', tenor: 'Tenor', alto: 'Alt', soprano: 'Sopran' }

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
  useScreenWakeLock(active && !alreadyAwake)

  if (practice) return <Practice voice={settings.voice} select={select}
    back={() => setPractice(false)} alreadyAwake={alreadyAwake} />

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
          <p>{!active ? 'Wähle deine Stimmlage und sing einen Ton.'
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
          <button className="primary" onClick={active ? stop : () => void start()}>
            {active ? <><Square size={18} fill="currentColor" />{mic === 'starting' ? 'Abbrechen' : 'Stoppen'}</>
              : <><Mic size={20} />Mikrofon starten</>}
          </button>
        </div>
        {!active && <button className="practice-link" onClick={() => setPractice(true)}>
          <Piano size={20} />Einsingen
        </button>}
        {!active && (
          <button className="icon-button library-link" onClick={openLibrary} aria-label="Bibliothek öffnen">
            <LibraryBig />
          </button>
        )}
      </div>
    </main>
  )
}

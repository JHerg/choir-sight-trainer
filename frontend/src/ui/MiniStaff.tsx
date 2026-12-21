import type { SingingVoice } from '../core/pitchSmoothing'
import { staffPosition } from '../core/staffPosition'

// The five lines run from y=100 (bottom) to y=52 (top).
const y = (step: number) => 100 - 6 * step

export function BassClef() {
  return (
    <g fill="currentColor">
      <path d="M17 96C29 89 40 77 40 63C40 56 37 53 32 53C26 53 22 58 22 62
        C25 57 33 59 33 65C33 72 21 73 20 64C20 56 26 51 33 51
        C42 51 47 57 47 65C47 77 32 91 17 97Z" />
      <circle cx="53" cy="58" r="2.3" />
      <circle cx="53" cy="70" r="2.3" />
    </g>
  )
}

export function TrebleClef({ octaveDown }: { octaveDown: boolean }) {
  return (
    <g fill="currentColor">
      <path d="M33 95C22 89 28 76 39 76C55 76 57 103 36 103
        C25 103 17 95 17 84C17 65 45 57 41 38
        C34 41 30 49 32 59L42 110C45 126 23 126 23 115
        A5 5 0 1 1 29 120C34 123 42 119 40 110L30 59
        C28 47 31 35 39 30C57 55 21 69 21 87
        C21 105 49 106 49 91C49 79 30 79 30 89Q30 92 34 94Z" />
      {octaveDown && (
        <path fillRule="evenodd" d="M34 132C28 126 42 124 39 130L38 132
          C45 139 28 140 32 134ZM36 131C43 126 30 126 36 131ZM36 133C29 139 43 139 36 133Z" />
      )}
    </g>
  )
}

export function MiniStaff({ note, voice }: { note: string, voice: SingingVoice }) {
  const { clef, step, sharp, ledgerSteps } = staffPosition(note, voice)
  return (
    <svg className="mini-staff" viewBox="0 0 240 160" aria-hidden="true">
      <g stroke="currentColor" strokeOpacity=".55">
        {[0, 2, 4, 6, 8].map(line => (
          <line key={line} x1="4" x2="236" y1={y(line)} y2={y(line)} />
        ))}
      </g>
      {clef === 'bass' ? <BassClef /> : <TrebleClef octaveDown={clef === 'treble_8vb'} />}
      {ledgerSteps.map(line => (
        <line key={line} x1="126" x2="154" y1={y(line)} y2={y(line)} stroke="currentColor" strokeWidth="1.5" />
      ))}
      {step !== null && (
        <g transform={`translate(140 ${y(step)})`} fill="var(--accent-primary)">
          {sharp && (
            <g transform="translate(-23 0)">
              <path d="M-3-14V16M3-16V14" stroke="var(--accent-primary)" strokeWidth="1.5" />
              <path d="M-6-4L6-8V-4L-6 0ZM-6 5L6 1V5L-6 9Z" />
            </g>
          )}
          <ellipse rx="8.5" ry="5.6" transform="rotate(-23)" />
        </g>
      )}
    </svg>
  )
}

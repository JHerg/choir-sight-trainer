import type { Report } from '../core/scoringEngine'
import { BottomSheet } from './BottomSheet'
import { ChevronUp } from 'lucide-react'

export function AssessmentSheet({ report }: { report: Report }) {
  const pitched = report.notes.some(n => n.intonationScore!==null)
  return <BottomSheet title="Auswertung" trigger={
    <button className="result-button">Auswertung · {report.rate} % <ChevronUp size={18}/></button>
  }>
    <p>{report.passed ? 'Bestanden' : 'Weiter üben'} · {report.rate} % der Punkte</p>
    <p>{report.clean} sauber · {report.close} fast getroffen · {report.notes.length} insgesamt</p>
    <p>Grün zählt voll, Gelb zur Hälfte.</p>
    {report.trend && <p>{report.trend}</p>}
    <ol className="results">
      {report.notes.map((result,i) =>
        <li key={result.noteId} data-status={result.status}>
          <div>Takt {result.measure} · Ton {i+1}</div>
          <strong>{result.feedback.join(' · ') || (result.coverage===null ? 'Einsatz exakt' : 'Gut getroffen')}</strong>
          {result.status!=='missed' && result.coverage!==null && <div>
            {pitched && <>Tonhöhe {result.intonationScore} % · Tonruhe {result.stabilityScore} % · </>}
            Notenwert abgedeckt {result.coverage} %
          </div>}
        </li>)}
    </ol>
  </BottomSheet>
}

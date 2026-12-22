import type { Report } from '../core/scoringEngine'
import { BottomSheet } from './BottomSheet'
import { ChevronUp } from 'lucide-react'
import { heatmap } from '../core/loopController'
import { CompareTake } from './ChoirControls'
import type { Recording } from '../audio/takeRecorder'

export function AssessmentSheet({ report, recording, practice }: {
  report:Report, recording?:Recording, practice?:(measure:number)=>void
}) {
  const pitched = report.notes.some(n => n.intonationScore!==null)
  return <BottomSheet title="Auswertung" trigger={
    <button className="result-button">Auswertung · {report.rate} % <ChevronUp size={18}/></button>
  }>
    <p>{report.passed ? 'Bestanden' : 'Weiter üben'} · {report.rate} % der Punkte</p>
    <p>{report.clean} sauber · {report.close} fast getroffen · {report.notes.length} insgesamt</p>
    <p>Grün zählt voll, Gelb zur Hälfte.</p>
    {report.trend && <p>{report.trend}</p>}
    {recording && <CompareTake recording={recording}/>}
    {practice && <section className="measure-review">
      <h3>Takte nachüben</h3>
      <p>Tippe auf einen Takt, um ihn als Phrase zu wiederholen.</p>
      <div>{heatmap(report.notes).map(({measure,rate})=>
        <button key={measure} data-result={rate>=85?'good':rate>=50?'warn':'bad'} onClick={()=>practice(measure)}>
          Takt {measure}<small>{rate} %</small>
        </button>)}</div>
    </section>}
    <ol className="results">
      {report.notes.map((result,i) =>
        <li key={result.noteId+':'+i} data-status={result.status}>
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

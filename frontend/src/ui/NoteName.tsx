export function NoteName({ note }: { note: string }) {
  const accidental = note.slice(1, -1)
  return (
    <span className="note-name">
      <span>{note[0]}</span>
      {accidental && <span className="note-accidental">{accidental}</span>}
      <span className="note-octave">{note.slice(-1)}</span>
    </span>
  )
}

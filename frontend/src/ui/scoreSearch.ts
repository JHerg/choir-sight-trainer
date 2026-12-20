export function searchSources(input:string,choir:boolean) {
  const title=input.trim()
  const query=(extra:string)=>[title,choir?extra:''].filter(Boolean).join(' ')
  return [
    {name:'CPDL / ChoralWiki',hint:'Empfohlen für Chor · kostenlos, oft MusicXML',
      href:'https://www.cpdl.org/wiki/index.php?'+new URLSearchParams({title:'Special:Search',search:query('SATB')})},
    {name:'MuseScore',hint:'Konto für Downloads · teils kostenpflichtig',
      href:'https://musescore.com/sheetmusic?'+new URLSearchParams({text:query('SATB')})},
    {name:'IMSLP',hint:'Überwiegend PDF, teils MusicXML',
      href:'https://imslp.org/index.php?'+new URLSearchParams({title:'Special:Search',search:query('choir')})},
    {name:'Web-Suche',hint:'Gezielt nach MXL und MusicXML suchen',
      href:'https://www.google.com/search?'+new URLSearchParams({q:query('SATB')+' (filetype:mxl OR filetype:musicxml)'})},
  ]
}

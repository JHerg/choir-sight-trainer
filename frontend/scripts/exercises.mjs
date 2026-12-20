import { mkdirSync, writeFileSync } from 'node:fs'
import { zipSync, strToU8 } from 'fflate'
import { Key } from 'tonal'

// Each string is a bar. A dot after a degree lengthens it, the following note is an eighth.
const studies = [
  ['Erste Schritte', '1232 1232 3212 1'],
  ['Die Tonleiter', '1234 5676 5432 1234 5432 1'],
  ['Dreiklang', '1353 1353 5313 5312 3212 1'],
  ['Terzen im Wechsel', '1324 3546 5753 4635 2413 2123 3212 1'],
  ['Quarten und Quinten', '1543 2654 3743 5142 6352 4132 5432 1'],
  ['Punktierter Tanz', '1.234 5:r 3.456 5.352 1:r 3.542 3.212 1'],
]
const metadata = []
const preamble = '<?xml version="1.0" encoding="UTF-8"?>'
const container = preamble + '<container xmlns="urn:oasis:names:tc:opendocument:xmlns:container" version="1.0"><rootfiles><rootfile full-path="score.xml" media-type="application/vnd.recordare.musicxml+xml"/></rootfiles></container>'
mkdirSync('public/exercises', {recursive:true})
for (const [level,[title,pattern]] of studies.entries()) {
  for (const [key,fifths] of [['C',0],['G',1],['F',-1]]) {
    const file = (level+1) + '-' + key + '.mxl'
    const scale = Key.majorKey(key).scale
    const bars = pattern.split(' ').map((bar,i) => {
      // Colon = dotted half, r = quarter rest.
      const steps = bar.match(/[1-7][.:]?|r/g)
      const notes = steps.map((s,j) => {
        if (s==='r') return '<note><rest/><duration>2</duration><type>quarter</type></note>'
        const name = scale[Number(s[0])-1]
        const alter = name.length === 1 ? '' : '<alter>' + (name[1]==='#'?1:-1) + '</alter>'
        const octave = 'CDEFGAB'.indexOf(name[0]) < 'CDEFGAB'.indexOf(key) ? 5 : 4
        const length = steps.length===1 ? 8 : s.endsWith(':') ? 6 : s.endsWith('.') ? 3 : steps[j-1]?.endsWith('.') ? 1 : 2
        const type = length===8 ? 'whole' : length===6 ? 'half' : length===1 ? 'eighth' : 'quarter'
        return '<note><pitch><step>'+name[0]+'</step>'+alter+'<octave>'+octave+'</octave></pitch><duration>'+length+'</duration><type>'+type+'</type>'+([3,6].includes(length)?'<dot/>':'')+'</note>'
      }).join('')
      const attributes = '<attributes><divisions>2</divisions><key><fifths>'+fifths+'</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>'
      return '<measure number="'+(i+1)+'">'+(i===0?attributes:'')+notes+'</measure>'
    })
    const xml = preamble + '<score-partwise version="4.0"><work><work-title>'+title+'</work-title></work><part-list><score-part id="P1"><part-name>Stimme</part-name></score-part></part-list><part id="P1">'+bars.join('')+'</part></score-partwise>'
    const bytes = zipSync({'META-INF/container.xml':strToU8(container),'score.xml':strToU8(xml)}, {mtime:new Date(2000,0,1)})
    writeFileSync('public/exercises/'+file,bytes)
    metadata.push({title,level:level+1,key,file})
  }
}
writeFileSync('src/exercises.json', JSON.stringify(metadata,null,2)+'\n')

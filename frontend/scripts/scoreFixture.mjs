export function sheet(parts,bars) {
  const names=['Bass','Tenor','Alt','Sopran'].slice(0,parts).reverse()
  return '<score-partwise version="4.0"><work><work-title>Probeblatt</work-title></work><part-list>'+
    names.map((name,i)=>'<score-part id="P'+i+'"><part-name>'+name+'</part-name></score-part>').join('')+
    '</part-list>'+names.map((name,i)=>{
      const low=name==='Bass'||name==='Tenor'
      const attributes='<attributes><divisions>1</divisions><key><fifths>0</fifths></key>'+
        '<time><beats>4</beats><beat-type>4</beat-type></time><clef>'+
        (low?'<sign>F</sign><line>4</line>':'<sign>G</sign><line>2</line>')+'</clef></attributes>'
      const notes=['Sing','mit'].map(word=>'<note><pitch><step>G</step><octave>'+(low?3:4)+
        '</octave></pitch><duration>2</duration><type>half</type><lyric number="1"><text>'+word+
        '</text></lyric><lyric number="2"><text>La</text></lyric></note>').join('')
      return '<part id="P'+i+'">'+Array.from({length:bars},(_,n)=>
        '<measure number="'+(n+1)+'">'+(n?'':attributes)+notes+'</measure>').join('')+'</part>'
    }).join('')+'</score-partwise>'
}

import type { expressionAt } from '../core/expression'

export type FocusSignsData=ReturnType<typeof expressionAt>

// Keep space for each mark outside the selection, with a separate baseline
// for syllables. Split rows inherit only the spans crossing that row.
export function signLayout(signs:FocusSignsData,offset:number,count:number,height:number,triplets:boolean) {
  const end=offset+count
  const symbols=signs.symbols.slice(offset,end)
  const spans=signs.spans.filter(s=>(s.from===null||s.from<end) && (s.to===null||s.to>=offset))
  const unit=Math.min(1.35,height/(triplets?190:165))
  const volta=offset===0 && signs.ending?22*unit:0
  const bracket=triplets?24*unit:0
  const fermata=symbols.some(s=>s.fermata)?24*unit:0
  const slur=spans.some(s=>s.kind==='slur')?21*unit:0
  const tie=spans.some(s=>s.kind==='tie')?16*unit:0
  const wedge=spans.some(s=>s.kind==='crescendo'||s.kind==='diminuendo')?17*unit:0
  const dynamic=symbols.some(s=>s.dynamic)?25*unit:0
  const left=offset===0 && signs.forward
  const right=end>=signs.symbols.length && signs.backward
  return {
    symbols,spans,unit,left,right,
    top:volta+bracket+fermata+slur,bottom:tie+wedge+dynamic,
    slur,tie,wedge,bracket,volta,
    ending:offset===0?signs.ending:undefined,
    endingStart:offset===0 && !!signs.endingStart,
    endingEnd:offset===0 && !!signs.endingEnd,
  }
}

export function Barline({side,x,top,bottom,repeat}:{side:'forward'|'backward',x:number,top:number,bottom:number,repeat:boolean}) {
  if (!repeat) return <path stroke="currentColor" d={'M'+x+' '+top+'V'+bottom}/>
  const height=bottom-top
  const s=Math.max(.65,Math.min(1.4,height/64))
  return <g data-sign={side} fill="currentColor" transform={'translate('+x+' '+top+') scale('+(side==='forward'?1:-1)+' 1)'}>
    <rect width={4.5*s} height={height}/>
    <rect x={8*s} width={1.6*s} height={height}/>
    <circle cx={15*s} cy={height*3/8} r={2.2*s}/>
    <circle cx={15*s} cy={height*5/8} r={2.2*s}/>
  </g>
}

interface Props {
  groups:number[]
  layout:ReturnType<typeof signLayout>
  offset:number
  x:(index:number)=>number
  start:number
  end:number
  top:number
  bottom:number
}

export function FocusSigns({layout,groups,offset,x,start,end,top,bottom}:Props) {
  const {symbols,spans,unit:u,slur,tie,wedge}=layout
  return <g fill="currentColor" pointerEvents="none">
    {layout.ending && (() => {
      const y=top-layout.top+3*u
      const hook=11*u
      const d=(layout.endingStart?`M${start} ${y+hook}V${y}`:`M${start} ${y}`)+
        `H${end}`+
        (layout.endingEnd && layout.ending===1?`V${y+hook}`:'')
      return <g data-sign={'ending'+layout.ending} color="var(--accent-primary)">
        <path fill="none" stroke="currentColor" strokeWidth={Math.max(1.4,1.6*u)} d={d}/>
        {layout.endingStart && <text x={start+6*u} y={y+13*u} fontWeight="700" fontSize={14*u}>{layout.ending}.</text>}
      </g>
    })()}
    {groups.map(i=>{
      const y=top-layout.top+layout.volta+layout.bracket/2
      const mid=x(i+1),gap=10*u
      return <g key={i} data-sign="triplet">
        <path fill="none" stroke="currentColor" strokeWidth={Math.max(1.3,1.5*u)}
          d={`M${x(i)-5*u} ${y+6*u}v${-6*u}H${mid-gap}M${mid+gap} ${y}H${x(i+2)+5*u}v${6*u}`}/>
        <text textAnchor="middle" x={mid} y={y+6*u} fontWeight="bold" fontStyle="italic" fontSize={17*u}>3</text>
      </g>
    })}
    {symbols.map((sign,i)=><g key={i}>
      {sign.fermata && <g data-sign="fermata" transform={'translate('+x(i)+' '+(top-slur-5*u)+') scale('+u+')'}>
        <path d="M-14 0C-12-19 12-19 14 0C10-14-10-14-14 0Z"/>
        <circle cy="-4" r="2.6"/>
      </g>}
      {sign.dynamic && <text data-sign="dynamic" x={x(i)} y={bottom+tie+wedge+18*u}
        textAnchor="middle" fontFamily="Georgia, serif" fontSize={21*u} fontWeight="bold" fontStyle="italic">
        {sign.dynamic}
      </text>}
    </g>)}
    {spans.map(({kind,from,to},i)=>{
      const left=from===null||from<offset
      const right=to===null||to>=offset+symbols.length
      const a=left?start:x(from-offset)+3*u
      const b=right?end:x(to-offset)-3*u
      const open=left && right?'both':left?'left':right?'right':undefined
      if (kind==='crescendo'||kind==='diminuendo') {
        // A continuation is already open at the break, never a new attack.
        const h1=(kind==='crescendo'?(left?3:0):(left?4:6))*u
        const h2=(kind==='diminuendo'?(right?3:0):(right?4:6))*u
        const y=bottom+tie+wedge/2
        return <path key={i} data-sign={kind} data-open={open} fill="none" stroke="currentColor" strokeWidth={Math.max(1.4,1.7*u)}
          d={`M${a} ${y-h1}L${b} ${y-h2}M${a} ${y+h1}L${b} ${y+h2}`}/>
      }
      const above=kind==='slur'
      const direction=above?-1:1
      const y=above?top-3*u:bottom+3*u
      const rise=direction*u*(above?15:9)
      const l=y+(left?rise*.7:0),r=y+(right?rise*.7:0)
      const dx=(b-a)*.22
      const peak=y+rise
      const inner=peak-direction*Math.max(2.4,2.9*u)
      return <path key={i} data-sign={kind} data-open={open}
        d={`M${a} ${l}C${a+dx} ${peak} ${b-dx} ${peak} ${b} ${r}C${b-dx} ${inner} ${a+dx} ${inner} ${a} ${l}Z`}/>
    })}
  </g>
}

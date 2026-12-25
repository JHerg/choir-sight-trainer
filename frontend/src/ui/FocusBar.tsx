import { useLayoutEffect, useRef, useState } from 'react'
import type { ClefType } from '../core/types'
import { computeFocusBeams } from '../core/beaming'
import { type inspectBar, noteValue, pitchName, staffPitch, staffStep } from '../core/editor'
import { BassClef, TrebleClef } from './MiniStaff'
import { Barline, FocusSigns, signLayout, type FocusSignsData } from './FocusSigns'

type Bar=ReturnType<typeof inspectBar>
type Item=Bar['items'][number]
export function Signature({clef,fifths}:{clef:ClefType,fifths:number}) {
  const signs=fifths>0?[8,5,9,6,3,7,4]:[4,7,3,6,2,5,1]
  return <g fill="currentColor">
    {clef==='bass'?<BassClef/>:<TrebleClef octaveDown={clef==='treble_8vb'}/>}
    {signs.slice(0,Math.abs(fifths)).map((s,i)=><text key={i} fontSize={30} x={64+16*i}
      y={100-6*(s-(clef==='bass'?2:0))+(fifths>0?10:4)}>{fifths>0?'♯':'♭'}</text>)}
  </g>
}

// Coordinates in units of one staff space. The same figures label the toolbar.
export function Glyph({beats,rest,down=false,beamed=false}:{beats:number,rest:boolean,down?:boolean,beamed?:boolean}) {
  const {base,dots}=noteValue(beats)
  return <g fill="currentColor">
    {rest ? base>=2?<rect x="-.6" y={base===2?'-.5':'-1'} width="1.2" height=".5"/>:
      base===1?<path d="M-.4-1.6L.38-.6L0 0L.48.8Q-.6.39.02 1.5Q-1.2.48-.01.39L-.49-.26L0-.86Z"/>:
      <g>
        <path d="M-.3-.8a.3.3 0 1 0 .24.49L.19-.43L-.31 1H-.09L.52-.93Q.12-.47 0-.55Q0-.8-.3-.8"/>
        {base<=.25 && <path transform="translate(.25 -.85)" d="M-.3-.8a.3.3 0 1 0 .24.49L.19-.43L-.31 1H-.09L.52-.93Q.12-.47 0-.55Q0-.8-.3-.8"/>}
      </g>:
      <g transform={down?'rotate(180)':undefined}>
        <ellipse rx={base>=4?.76:.6} ry=".4" transform="rotate(-20)" fill={base>=2?'var(--bg-canvas)':'currentColor'} stroke="currentColor" strokeWidth=".14"/>
        {!beamed && base<4 && <path d="M.56-.1V-2.85" stroke="currentColor" strokeWidth=".12"/>}
        {!beamed && base<1 && <path d="M.5-2.86C.75-2.15 1.86-1.78 1.1-.72Q1.44-1.68.5-1.96Z"/>}
        {!beamed && base<=.25 && <path d="M.5-2.08C.78-1.41 1.87-1.1 1.16-.16Q1.4-.97.5-1.26Z"/>}
      </g>}
    {dots>=1 && <circle cx={dots===2?'.96':'1'} cy="-.28" r={dots===2?'.13':'.14'}/>}
    {dots===2 && <circle cx="1.36" cy="-.28" r=".13"/>}
  </g>
}

interface Props {
  bar:Bar
  reference?:Bar
  signs:FocusSignsData
  captions?:string[]
  selected:number
  writable:boolean
  space:boolean
  onTap:(index:number,line:number)=>void
}

export function FocusBar({bar,signs,selected,writable,space,onTap,captions,reference}:Props) {
  const host=useRef<HTMLDivElement>(null)
  const [size,resize]=useState({width:360,height:300})
  useLayoutEffect(()=>{
    if (typeof ResizeObserver==='undefined') return
    const observer=new ResizeObserver(([entry])=>{
      if (entry) resize({width:entry.contentRect.width,height:entry.contentRect.height})
    })
    observer.observe(host.current!)
    return ()=>observer.disconnect()
  },[])
  const columns:(Item|undefined)[]=space?[...bar.items,undefined]:bar.items
  // Prefer a second staff to shrinking the tap targets on dense phone bars.
  const split=size.height>=(captions?232:288) && size.width*.72-4<columns.length*(captions?60:46)
  let count=split?Math.ceil(columns.length/2):columns.length
  const crossing=columns[count]?.triplet
  if (crossing && crossing.start<count) {
    // Break only between complete groups, even with a trailing insertion slot.
    const before=crossing.start,after=before+3
    count=before>0 && (after>=columns.length || count-before===1)?before:after
  } else if (split && count<columns.length) {
    // Prefer breaking between complete beam groups when wrapping dense bars onto two rows.
    const beam=computeFocusBeams(columns,bar.expected||4,bar.unit||4)
      .find(g=>g.items[0]!.index<count && g.items.at(-1)!.index>=count)
    if (beam) {
      const before=beam.items[0]!.index,after=beam.items.at(-1)!.index+1
      if (before>0 || after<columns.length) {
        count=before>0 && (after>=columns.length || count-before<=after-count)?before:after
      }
    }
  }
  const rows=count<columns.length?2:1
  return <div className="focus-staves" ref={host}>
    {Array.from({length:rows},(_,row)=><StaffRow key={row} bar={bar} signs={signs} writable={writable} reference={reference}
      captions={captions?.slice(row*count,row?undefined:count)}
      selected={selected-row*count} offset={row*count} onTap={(i,n)=>onTap(row*count+i,n)}
      columns={columns.slice(row*count,row?undefined:count)} size={{width:size.width,height:size.height/rows}}/>)}
  </div>
}

function StaffRow({bar,signs,columns,offset,size,writable,selected,onTap,captions,reference}:Omit<Props,'space'>&{
  columns:(Item|undefined)[],offset:number,size:{width:number,height:number}
}) {
  const host=useRef<HTMLDivElement>(null)
  const [hint,preview]=useState<{index:number,line:number}>()
  const {clef,fifths}=bar
  const lines=columns.map(n=>n?.pitch?staffStep(n.pitch,clef):4)
  const range=Math.max(9,...lines.map(n=>Math.abs(n-4)))
  const height=Math.max(1,Math.min(416,size.height))
  const guideHeight=reference?Math.max(0,Math.min(72,height*.26,height-44)):0
  const staffHeight=Math.max(1,height-guideHeight-(captions?30:0))
  const groups=columns.flatMap((item,i)=>item?.triplet?.start===offset+i?[i]:[])
  const layout=signLayout(signs,offset,columns.length,staffHeight,groups.length>0)
  const extent=Math.max(6.3,...lines.map(n=>Math.abs(n-4)+1.4))
  const middle=(staffHeight+layout.top-layout.bottom)/2
  // Keep the staff in proportion to the clef and noteheads on tall phones.
  const marked=layout.top || layout.bottom || layout.left || layout.right
  const step=Math.min(staffHeight/(2*range+4),(staffHeight-layout.top-layout.bottom)/(2*extent+1),
    marked?size.width/33:Infinity)
  const y=(line:number)=>middle+(4-line)*step
  const top=layout.top?middle-extent*step:2
  const bottom=layout.bottom?middle+extent*step:staffHeight-2
  const repeatWidth=3+18*Math.max(.65,Math.min(1.4,step/8))
  const start=layout.left?repeatWidth:0
  const tail=layout.right?repeatWidth:4
  const clefWidth=Math.min((68+16*Math.abs(fifths))*step/6,size.width*.28,178)
  const header=start+clefWidth
  const width=Math.max(46,(size.width-header-tail)/Math.max(1,columns.length))
  const total=Math.max(size.width,header+width*columns.length+tail)
  const center=(i:number)=>header+width*(i+.5)
  const scale=Math.min(2*step,width/2.95,36)
  const beamGroups=computeFocusBeams(columns,bar.expected||4,bar.unit||4)
  const beamed=new Map<number,{down:boolean}>()
  const groupLayouts=beamGroups.map(group=>{
    const avg=group.items.reduce((sum,it)=>sum+(lines[it.index]??4),0)/group.items.length
    const down=avg>=4
    for (const it of group.items) beamed.set(it.index,{down})
    return {group,down}
  })
  const colGeom=columns.map((item,i)=>{
    const x=center(i)
    const sign=item?.explicit && item.pitch?['𝄫','♭','♮','♯','𝄪'][item.pitch.alter+2]:''
    const doubleDot=!!item && !item.triplet && noteValue(item.beats).dots===2
    const noteScale=sign && doubleDot ? Math.min(scale,width/4) : sign ? Math.min(scale,width/3.65) : doubleDot ? Math.min(scale,width/3.35) : scale
    const shiftX=(sign?noteScale*.22:0)-(doubleDot?noteScale*.14:0)
    return {x,nx:x+shiftX,sign,noteScale}
  })
  const activeGroup=columns[selected]?.triplet
  const groupStart=activeGroup && activeGroup.start-offset
  useLayoutEffect(()=>{
    const scroller=host.current
    if (!scroller) return
    const showGroup=groupStart!==undefined && width*3<=size.width
    const left=header+(showGroup?groupStart:Math.max(0,selected))*width
    const right=left+width*(showGroup?3:1)
    if (selected<=0 || selected>=columns.length) scroller.scrollLeft=0
    else if (left<scroller.scrollLeft) scroller.scrollLeft=left
    else if (right>scroller.scrollLeft+size.width) scroller.scrollLeft=right-size.width
  },[selected,groupStart,width,header,size.width,columns.length,bar.count])
  function position(button:HTMLButtonElement,clientY:number) {
    const rect=button.getBoundingClientRect()
    return Math.max(4-range,Math.min(4+range,Math.round(4+(middle-(clientY-rect.top))/step)))
  }
  return <div className="focus-scroll" ref={host}>
    <div className="focus-bar" style={{width:total,height}}>
      <svg width={total} height={height} aria-hidden="true">
        {reference && guideHeight>0 && <Guide bar={bar} reference={reference} offset={offset} count={columns.length}
          height={guideHeight} header={header} width={width} total={total}/>}
        <g transform={'translate(0 '+guideHeight+')'}>
        {Array.from({length:Math.floor(range/2)*2+1},(_,i)=>4+2*(i-Math.floor(range/2))).map(line=>
          <line key={line} x1={0} x2={total} y1={y(line)} y2={y(line)} stroke="currentColor" strokeOpacity={line<0||line>8?.16:.58}
            visibility={y(line)<top||y(line)>bottom?'hidden':undefined}/>)}
        <Barline side="forward" x={1} top={y(8)} bottom={y(0)} repeat={layout.left}/>
        <Barline side="backward" x={total-1} top={y(8)} bottom={y(0)} repeat={layout.right}/>
        <g transform={'translate('+start+' '+y(0)+') scale('+clefWidth/(68+16*Math.abs(fifths))+' '+step/6+') translate(0 -100)'}>
          <Signature clef={clef} fifths={fifths}/>
        </g>
        {columns.map((item,i)=>{
          const {x,nx,sign,noteScale}=colGeom[i]!
          const line=lines[i]??4
          const active=selected===i
          const caption=captions?.[i]
          const fontSize=Math.min(20,Math.max(14,(width-14)/Math.max(1,(caption?.length??0)*.62)))
          const beam=beamed.get(i)
          return <g key={i} color={active||!item?'var(--accent-primary)':'currentColor'}>
            {(active||!item) && <rect x={x-width/2+3} y={top} width={width-6} height={Math.max(0,bottom-top)} rx="14" fill="currentColor"
              fillOpacity={active?.12:.035} stroke="currentColor" strokeOpacity=".65" strokeDasharray={item?undefined:'5 6'}/>}
            {item ? <g transform={'translate('+nx+' '+y(line)+') scale('+noteScale+')'}>
              {sign && <text x="-.75" y=".57" fontSize="1.9" fill="currentColor" textAnchor="end">{sign}</text>}
              {Array.from({length:Math.floor(Math.abs(line-4)/2)-2},(_,j)=>{
                const ledger=line<0?-2-j*2:10+j*2
                return <path key={j} stroke="currentColor" strokeWidth=".07" d={'M-.85 '+((y(ledger)-y(line))/noteScale)+'h1.7'}/>
              })}
              <Glyph beats={item.triplet?.base??item.beats} rest={!item.pitch} down={beam?beam.down:line>=4} beamed={!!beam}/>
            </g>:<path d={'M'+(x-10)+' '+middle+'h20m-10 -10v20'} stroke="currentColor" strokeWidth="3" strokeLinecap="round"/>}
            {caption && <text className="focus-syllable" x={x} y={height-guideHeight-10} textAnchor="middle"
              fontSize={fontSize} fill="currentColor" fontWeight={active?650:450}
              textLength={fontSize===14 && caption.length*fontSize*.62>width-14?width-14:undefined} lengthAdjust="spacingAndGlyphs">{caption}</text>}
            {hint?.index===i && writable && <g>
              <ellipse cx={x} cy={y(hint.line)} rx={scale*.6} ry={scale*.42} fill="var(--accent-primary)" opacity=".48"/>
              <text x={x} y={hint.line>4?height-guideHeight-8:21} textAnchor="middle" fill="var(--accent-primary)" fontSize="16">{pitchName(staffPitch(hint.line,clef,fifths))}</text>
            </g>}
          </g>
        })}
        {groupLayouts.map(({group,down},gi)=>{
          const pts=group.items.map(it=>{
            const g=colGeom[it.index]!
            const ny=y(lines[it.index]??4)
            return {
              index:it.index,
              sx:g.nx+(down?-.56:.56)*g.noteScale,
              sy:ny+(down?.1:-.1)*g.noteScale,
              ny,
              ns:g.noteScale,
            }
          })
          const sxByIndex=new Map(pts.map(p=>[p.index,p.sx]))
          const stemW=Math.max(1.4,.12*scale)
          const beamH=Math.max(3.2,.34*scale)
          const rawBeamY=down
            ? Math.max(...pts.map(p=>p.ny+2.85*p.ns))
            : Math.min(...pts.map(p=>p.ny-2.85*p.ns))
          const beamY=Math.max(top+beamH/2+2,Math.min(bottom-beamH/2-2,rawBeamY))
          const y2=beamY+(down?-1:1)*beamH*1.65
          const firstX=pts[0]!.sx-stemW/2
          const lastX=pts.at(-1)!.sx+stemW/2
          const hookW=Math.min(16,Math.max(8,width*.28))
          return <g key={gi} data-sign="beam" pointerEvents="none">
            {pts.map(p=><line key={p.index} x1={p.sx} y1={p.sy} x2={p.sx} y2={beamY}
              stroke={selected===p.index?'var(--accent-primary)':'currentColor'} strokeWidth={stemW}/>)}
            <rect x={firstX} y={beamY-beamH/2} width={Math.max(stemW,lastX-firstX)} height={beamH} fill="currentColor" rx=".6"/>
            {group.level2Spans.map((span,si)=>{
              const x1=(sxByIndex.get(span.from)??firstX)-stemW/2
              const x2=(sxByIndex.get(span.to)??lastX)+stemW/2
              return <rect key={'s'+si} x={x1} y={y2-beamH/2} width={Math.max(stemW,x2-x1)} height={beamH} fill="currentColor" rx=".6"/>
            })}
            {group.level2Hooks.map((hook,hi)=>{
              const sx=sxByIndex.get(hook.index)??firstX
              const hx=hook.direction==='forward'?sx-stemW/2:sx+stemW/2-hookW
              return <rect key={'h'+hi} x={hx} y={y2-beamH/2} width={hookW} height={beamH} fill="currentColor" rx=".6"/>
            })}
          </g>
        })}
        <FocusSigns layout={layout} groups={groups} offset={offset} x={center} start={header} end={total-tail} top={top} bottom={bottom}/>
        </g>
      </svg>
      {columns.map((item,i)=><button key={i} type="button" aria-pressed={selected===i}
        disabled={!!captions&&!item?.pitch}
        onMouseDown={e=>{if(captions)e.preventDefault()}}
        aria-label={item?'Position '+(offset+i+1)+' · '+pitchName(item.pitch):'Note am Taktende einsetzen'}
        style={{left:header+width*i,width,top:guideHeight}}
        onPointerMove={e=>preview({index:i,line:position(e.currentTarget,e.clientY)})}
        onPointerDown={e=>preview({index:i,line:position(e.currentTarget,e.clientY)})}
        onPointerLeave={()=>preview(undefined)} onPointerCancel={()=>preview(undefined)}
        onClick={e=>{preview(undefined);onTap(i,e.detail?position(e.currentTarget,e.clientY):lines[i]??4)}}/>)}
    </div>
  </div>
}

// Map matching onsets to the active columns and interpolate intervening notes.
function Guide({bar,reference,offset,count,height,header,width,total}:{
  bar:Bar,reference:Bar,offset:number,count:number,height:number,header:number,width:number,total:number
}) {
  const step=Math.min(height/18,header*6/(68+16*Math.abs(reference.fifths)))
  const y=(line:number)=>height/2+(4-line)*step
  const starts=Array.from({length:count},(_,i)=>bar.items[offset+i]?.start??bar.actual*4/bar.unit)
  const end=bar.items[offset+count]?.start??Math.max(bar.actual,bar.expected)*4/bar.unit
  return <g opacity=".48" pointerEvents="none" data-guide="true">
    {[0,2,4,6,8].map(line=><line key={line} x2={total} y1={y(line)} y2={y(line)} stroke="currentColor" opacity=".55"/>)}
    <g transform={'translate(0 '+y(0)+') scale('+step/6+') translate(0 -100)'}>
      <Signature clef={reference.clef} fifths={reference.fifths}/>
    </g>
    {reference.items.map((n,i)=>{
      if (n.start<(starts[0]??0) || n.start>=end || !count) return null
      const after=starts.findIndex(t=>t>n.start)
      const col=(after<0?count:after)-1
      const t=starts[col]!
      const fraction=(n.start-t)/((starts[col+1]??end)-t)
      const x=header+width*(col+(col===count-1?.5+.44*fraction:.5+fraction))
      const line=n.pitch?staffStep(n.pitch,reference.clef):4
      return <g key={i} transform={'translate('+x+' '+y(line)+') scale('+step*2+')'}>
        <Glyph beats={n.triplet?.base??n.beats} rest={!n.pitch} down={line>=4}/>
      </g>
    })}
  </g>
}

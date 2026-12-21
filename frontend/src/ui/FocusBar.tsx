import { useLayoutEffect, useRef, useState } from 'react'
import type { ClefType } from '../core/types'
import { type inspectBar, pitchName, staffPitch, staffStep } from '../core/editor'
import { BassClef, TrebleClef } from './MiniStaff'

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

export function noteValue(beats:number) {
  const dotted=[.75,1.5,3,6].includes(beats)
  return {dotted,base:dotted?beats/1.5:beats}
}

// Coordinates in units of one staff space. The same figures label the toolbar.
export function Glyph({beats,rest,down=false}:{beats:number,rest:boolean,down?:boolean}) {
  const {base,dotted}=noteValue(beats)
  return <g fill="currentColor">
    {rest ? base>=2?<rect x="-.6" y={base===2?'-.5':'-1'} width="1.2" height=".5"/>:
      base===1?<path d="M-.4-1.6L.38-.6L0 0L.48.8Q-.6.39.02 1.5Q-1.2.48-.01.39L-.49-.26L0-.86Z"/>:
      <path d="M-.3-.8a.3.3 0 1 0 .24.49L.19-.43L-.31 1H-.09L.52-.93Q.12-.47 0-.55Q0-.8-.3-.8"/>:
      <g transform={down?'rotate(180)':undefined}>
        <ellipse rx={base>=4?.76:.6} ry=".4" transform="rotate(-20)" fill={base>=2?'var(--bg-canvas)':'currentColor'} stroke="currentColor" strokeWidth=".14"/>
        {base<4 && <path d="M.56-.1V-2.85" stroke="currentColor" strokeWidth=".12"/>}
        {base<1 && <path d="M.5-2.86C.75-2.15 1.86-1.78 1.1-.72Q1.44-1.68.5-1.96Z"/>}
      </g>}
    {dotted && <circle cx="1" cy="-.28" r=".14"/>}
  </g>
}

interface Props {
  bar:Bar
  captions?:string[]
  selected:number
  writable:boolean
  space:boolean
  onTap:(index:number,line:number)=>void
}

export function FocusBar({bar,selected,writable,space,onTap,captions}:Props) {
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
  const rows=split?2:1
  const count=Math.ceil(columns.length/rows)
  return <div className="focus-staves" ref={host}>
    {Array.from({length:rows},(_,row)=><StaffRow key={row} bar={bar} writable={writable}
      captions={captions?.slice(row*count,(row+1)*count)}
      selected={selected-row*count} offset={row*count} onTap={(i,n)=>onTap(row*count+i,n)}
      columns={columns.slice(row*count,(row+1)*count)} size={{width:size.width,height:size.height/rows}}/>)}
  </div>
}

function StaffRow({bar,columns,offset,size,writable,selected,onTap,captions}:Omit<Props,'space'>&{
  columns:(Item|undefined)[],offset:number,size:{width:number,height:number}
}) {
  const host=useRef<HTMLDivElement>(null)
  const [hint,preview]=useState<{index:number,line:number}>()
  const {clef,fifths}=bar
  const lines=columns.map(n=>n?.pitch?staffStep(n.pitch,clef):4)
  const range=Math.max(9,...lines.map(n=>Math.abs(n-4)))
  const height=Math.max(1,Math.min(416,size.height))
  const staffHeight=Math.max(1,height-(captions?30:0))
  const step=staffHeight/(2*range+4)
  const y=(line:number)=>staffHeight/2+(4-line)*step
  const header=Math.min((68+16*Math.abs(fifths))*step/6,size.width*.28,178)
  const width=Math.max(46,(size.width-header-4)/Math.max(1,columns.length))
  const total=Math.max(size.width,header+width*columns.length+4)
  const scale=Math.min(2*step,width/2.95,36)
  useLayoutEffect(()=>{
    const scroller=host.current
    if (!scroller) return
    const left=header+Math.max(0,selected)*width
    if (selected<=0 || selected>=columns.length) scroller.scrollLeft=0
    else if (left<scroller.scrollLeft) scroller.scrollLeft=left
    else if (left+width>scroller.scrollLeft+size.width) scroller.scrollLeft=left+width-size.width
  },[selected,width,header,size.width,columns.length,bar.count])
  function position(button:HTMLButtonElement,clientY:number) {
    const rect=button.getBoundingClientRect()
    return Math.max(4-range,Math.min(4+range,Math.round(4+(height/2-(clientY-rect.top))/step)))
  }
  return <div className="focus-scroll" ref={host}>
    <div className="focus-bar" style={{width:total,height}}>
      <svg width={total} height={height} aria-hidden="true">
        {Array.from({length:Math.floor(range/2)*2+1},(_,i)=>4+2*(i-Math.floor(range/2))).map(line=>
          <line key={line} x1={0} x2={total} y1={y(line)} y2={y(line)} stroke="currentColor" strokeOpacity={line<0||line>8?.16:.58} />)}
        <path stroke="currentColor" d={'M1 '+y(8)+'V'+y(0)+'M'+(total-1)+' '+y(8)+'V'+y(0)}/>
        <g transform={'translate(0 '+y(0)+') scale('+header/(68+16*Math.abs(fifths))+' '+step/6+') translate(0 -100)'}>
          <Signature clef={clef} fifths={fifths}/>
        </g>
        {columns.map((item,i)=>{
          const x=header+width*(i+.5)
          const line=lines[i]??4
          const sign=item?.explicit && item.pitch?['𝄫','♭','♮','♯','𝄪'][item.pitch.alter+2]:''
          const active=selected===i
          const caption=captions?.[i]
          const fontSize=Math.min(20,Math.max(14,(width-14)/Math.max(1,(caption?.length??0)*.62)))
          const noteScale=sign?Math.min(scale,width/3.65):scale
          return <g key={i} color={active||!item?'var(--accent-primary)':'currentColor'}>
            {(active||!item) && <rect x={x-width/2+3} y="2" width={width-6} height={height-4} rx="14" fill="currentColor"
              fillOpacity={active?.12:.035} stroke="currentColor" strokeOpacity=".65" strokeDasharray={item?undefined:'5 6'}/>}
            {item ? <g transform={'translate('+(x+(sign?noteScale*.22:0))+' '+y(line)+') scale('+noteScale+')'}>
              {sign && <text x="-.75" y=".57" fontSize="1.9" fill="currentColor" textAnchor="end">{sign}</text>}
              {Array.from({length:Math.floor(Math.abs(line-4)/2)-2},(_,j)=>{
                const ledger=line<0?-2-j*2:10+j*2
                return <path key={j} stroke="currentColor" strokeWidth=".07" d={'M-.85 '+((y(ledger)-y(line))/noteScale)+'h1.7'}/>
              })}
              <Glyph beats={item.beats} rest={!item.pitch} down={line>=4}/>
            </g>:<path d={'M'+(x-10)+' '+(height/2)+'h20m-10 -10v20'} stroke="currentColor" strokeWidth="3" strokeLinecap="round"/>}
            {caption && <text className="focus-syllable" x={x} y={height-10} textAnchor="middle"
              fontSize={fontSize} fill="currentColor" fontWeight={active?650:450}
              textLength={fontSize===14 && caption.length*fontSize*.62>width-14?width-14:undefined} lengthAdjust="spacingAndGlyphs">{caption}</text>}
            {hint?.index===i && writable && <g>
              <ellipse cx={x} cy={y(hint.line)} rx={scale*.6} ry={scale*.42} fill="var(--accent-primary)" opacity=".48"/>
              <text x={x} y={hint.line>4?height-8:21} textAnchor="middle" fill="var(--accent-primary)" fontSize="16">{pitchName(staffPitch(hint.line,clef,fifths))}</text>
            </g>}
          </g>
        })}
      </svg>
      {columns.map((item,i)=><button key={i} type="button" aria-pressed={selected===i}
        disabled={!!captions&&!item?.pitch}
        onMouseDown={e=>{if(captions)e.preventDefault()}}
        aria-label={item?'Position '+(offset+i+1)+' · '+pitchName(item.pitch):'Note am Taktende einsetzen'}
        style={{left:header+width*i,width}}
        onPointerMove={e=>preview({index:i,line:position(e.currentTarget,e.clientY)})}
        onPointerDown={e=>preview({index:i,line:position(e.currentTarget,e.clientY)})}
        onPointerLeave={()=>preview(undefined)} onPointerCancel={()=>preview(undefined)}
        onClick={e=>{preview(undefined);onTap(i,e.detail?position(e.currentTarget,e.clientY):lines[i]??4)}}/>)}
    </div>
  </div>
}

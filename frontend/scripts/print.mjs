// Run after npm run build. Use synthetic scores and a fresh, offline browser profile.
import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { preview } from 'vite'

function sheet(parts,bars) {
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

const base='/choir-sight-trainer/'
const server=await preview({configFile:false,base,appType:'mpa',preview:{host:'localhost',port:4194}})
const url=new URL(base,server.resolvedUrls.local[0]).href
let browser
try {
  mkdirSync('node_modules/.cache',{recursive:true})
  browser=await chromium.launch({channel:process.env.CHROME_CHANNEL||'chrome'})
  for (const theme of ['light','dark']) for (const parts of [1,4]) {
    const bars=parts===1?4:48
    const name='print-'+theme+'-'+parts
    const page=await browser.newPage({colorScheme:'light',viewport:{width:390,height:844},isMobile:true,hasTouch:true})
    const errors=[]
    page.setDefaultTimeout(15000)
    page.on('pageerror',err=>errors.push(err.message))
    page.context().on('request',req=>{
      if (req.url().startsWith('http')&&!req.url().startsWith(url)) errors.push(req.url())
    })
    await page.addInitScript(()=>{ window.print=()=>{window.printCalled=true} })
    const tap=label=>page.getByRole('button',{name:label,exact:true}).tap()
    await page.goto(url)
    await page.evaluate(async()=>{await navigator.serviceWorker.ready})
    await page.context().setOffline(true)
    await page.reload()
    if (theme==='dark') await tap('Dunkler Modus')
    await tap('Bibliothek')
    await page.locator('.library input[type=file]').first().setInputFiles({
      name:'Probeblatt.musicxml',mimeType:'application/xml',buffer:Buffer.from(sheet(parts,bars)),
    })
    await page.locator('.score-paper .vf-notehead').first().waitFor()
    if (parts===4) {
      await tap('Lesetraining einstellen')
      const all=page.getByRole('switch',{name:'Alle Stimmen zeigen'})
      if (await all.getAttribute('aria-checked')==='false') await all.tap()
      await tap('Schließen')
      await page.getByRole('dialog').waitFor({state:'detached'})
    }
    await page.locator('.score-paper .vf-measure').nth(bars*parts-1).waitFor()
    const scroll=page.locator('.score-scroll')
    const before=await scroll.evaluate(el=>{el.scrollTop=210;return el.scrollTop})
    await tap('Stück-Menü')
    await tap('Drucken / PDF')
    await tap('Druckdialog öffnen')
    assert.ok(await page.evaluate(()=>window.printCalled))
    await page.emulateMedia({media:'print'})
    const counts=await page.evaluate(()=>{
      const root=document.querySelector('.print-score')
      if (getComputedStyle(root).backgroundColor!=='rgb(255, 255, 255)' ||
        [...document.body.children].some(el=>el!==root && el.getClientRects().length)) throw Error('Druckansicht')
      return [...root.querySelectorAll('.print-page svg')].map(svg=>{
        const b=svg.getBBox(),v=svg.viewBox.baseVal
        if (b.x<v.x || b.y<v.y || b.x+b.width>v.x+v.width || b.y+b.height>v.y+v.height) throw Error('SVG beschnitten')
        for (const el of svg.querySelectorAll('path,text,line')) for (const attr of ['fill','stroke'])
          if (!['none','rgb(0, 0, 0)'].includes(getComputedStyle(el)[attr])) throw Error('Farbige Noten')
        return [svg.querySelectorAll('.osmd-staffline').length,svg.querySelectorAll('.vf-measure').length]
      })
    })
    assert.equal(counts.reduce((sum,[,n])=>sum+n,0),bars*parts)
    assert.ok(counts.every(([n])=>n>0 && n%parts===0))
    assert.ok(parts===1?counts.length===1:counts.length>1)
    const pdf=await page.pdf({preferCSSPageSize:true,printBackground:true,path:'node_modules/.cache/'+name+'.pdf'})
    await page.emulateMedia({media:'screen'})
    await page.locator('.print-score').waitFor({state:'detached'})
    await page.waitForFunction(top=>document.querySelector('.score-scroll').scrollTop===top,before)
    assert.equal(await page.evaluate(()=>document.documentElement.dataset.theme),theme)
    assert.equal(await page.locator('.score-paper .vf-measure').count(),bars*parts)
    assert.deepEqual(errors,[])
    const doc=await getDocument({data:new Uint8Array(pdf),useSystemFonts:true}).promise
    assert.equal(doc.numPages,counts.length)
    for (let n=1;n<=doc.numPages;n++) {
      const printed=await doc.getPage(n)
      const text=(await printed.getTextContent()).items.map(item=>item.str).join(' ')
      if (n===1) assert.match(text,parts===1?/Probeblatt.*Bass/:/Probeblatt.*SATB/)
      assert.doesNotMatch(text,/Druckdialog|Drucken|Bibliothek|Schließen|BPM/)
      assert.equal(text.match(/Sing/g)?.length,counts[n-1][1])
      const ops=(await printed.getOperatorList()).fnArray
      assert.ok(ops.includes(OPS.constructPath))
      assert.ok(!ops.includes(OPS.paintImageXObject) && !ops.includes(OPS.paintInlineImageXObject))
    }
    console.log(name,doc.numPages,'Seiten, Systeme pro Seite',counts.map(([n])=>n/parts))
    await doc.destroy()
    await page.context().close()
  }
} finally {
  await browser?.close()
  await server.close()
}

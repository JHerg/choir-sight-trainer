// Run against npm run build with a synthetic score and a fresh offline profile.
import assert from 'node:assert/strict'
import { mkdirSync, readFileSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { preview } from 'vite'
import { sheet } from './scoreFixture.mjs'

const triplets=process.argv.includes('--triplets')
const unison=triplets || process.argv.includes('--unison')
const pitches=unison?['C3','C3','C3','C3']:['G2','G2','A2','B2','C3','D3']
const first=pitches.map(([step,octave],i)=>
  '<note><pitch><step>'+step+'</step><octave>'+octave+'</octave></pitch>'+
  (unison?'<duration>4</duration><type>quarter</type>':i<4?'<duration>1</duration><type>16th</type>':'<duration>6</duration><type>quarter</type><dot/>')+
  '<lyric number="1"><text>La</text></lyric><lyric number="2"><text>Nu</text></lyric></note>').join('')
const music=sheet(1,16).replace('<divisions>1','<divisions>4').replaceAll('<duration>2','<duration>8')
  .replace(/<note>.*?<\/measure>/,first+'</measure>')
const base='/choir-sight-trainer/'
const server=await preview({configFile:false,base,appType:'mpa',preview:{host:'localhost',port:4198}})
const url=new URL(base,server.resolvedUrls.local[0]).href
const out='node_modules/.cache/'+(triplets?'triplet-':unison?'focus-':'expr-')
let browser
try {
  mkdirSync('node_modules/.cache',{recursive:true})
  browser=await chromium.launch({channel:process.env.CHROME_CHANNEL||'chrome',args:['--mute-audio']})
  for (const theme of ['light','dark']) for (const mobile of [true,false]) {
    const sizes=mobile?[[390,844],[844,390],[320,568],[568,320]]:[[1280,800]]
    const page=await browser.newPage({colorScheme:'light',isMobile:mobile,hasTouch:mobile,
      viewport:{width:sizes[0][0],height:sizes[0][1]}})
    const errors=[]
    page.setDefaultTimeout(10000)
    page.on('pageerror',err=>errors.push(err.message))
    page.context().on('request',req=>{
      if (req.url().startsWith('http')&&!req.url().startsWith(url)) errors.push(req.url())
    })
    await page.goto(url)
    await page.evaluate(async()=>{await navigator.serviceWorker.ready})
    await page.context().setOffline(true)
    await page.reload()
    const tap=name=>page.getByRole('button',{name,exact:true})[mobile?'tap':'click']()
    if (theme==='dark') await tap('Dunkler Modus')
    await tap('Bibliothek')
    await page.locator('.library input[type=file]').first().setInputFiles({
      name:'Probe.musicxml',mimeType:'application/xml',buffer:Buffer.from(music),
    })
    await page.locator('.score-paper .vf-notehead').first().waitFor()
    const position=n=>tap('Position '+n+' · '+pitches[n-1])
    async function enter() {
      await tap('Stück-Menü')
      await tap('Korrektur & Bleistift')
      await page.locator('.score-paper [role=button]').first().click()
    }
    async function verifySigns() {
      for (const sign of ['forward','backward','tie','slur','dynamic','crescendo','fermata',...(triplets?['triplet']:[])]) {
        const nodes=page.locator('.focus-bar svg [data-sign="'+sign+'"]')
        assert.ok(await nodes.count()>0,sign)
        const fits=await nodes.evaluateAll(items=>items.every(el=>{
          const b=el.getBoundingClientRect(),svg=el.ownerSVGElement.getBoundingClientRect()
          return b.width>0 && b.height>0 && b.left>=svg.left && b.right<=svg.right && b.top>=svg.top && b.bottom<=svg.bottom
        }))
        assert.ok(fits,sign+' außerhalb des Fokus-Takts')
      }
    }
    await enter()
    async function check(tab) {
      for (const [width,height] of sizes) {
        await page.setViewportSize({width,height})
        // Wait until ResizeObserver has fitted each SVG to the rotated viewport.
        await page.waitForFunction(()=>{
          const rows=[...document.querySelectorAll('.focus-scroll')]
          return rows.length>0 && rows.every(row=>{
            const bar=row.querySelector('.focus-bar')
            return bar && bar.offsetWidth>=row.clientWidth-1 && bar.offsetHeight>44 &&
              Math.abs(bar.offsetHeight-Math.min(416,row.clientHeight))<=1
          })
        })
        await page.screenshot({path:out+theme+'-'+tab+'-'+width+'.png'})
        if (tab==='signs') await verifySigns()
        const bad=await page.locator('.bar-dock button,.bar-dock select,.focus-scroll').evaluateAll(nodes=>nodes.flatMap(node=>{
          const r=node.getBoundingClientRect()
          return r.width<44 || r.height<44 || r.left<-.5 || r.right>innerWidth+.5 || r.bottom>innerHeight+.5
            ?[[node.textContent,r.x,r.y,r.width,r.height]]:[]
        }))
        assert.deepEqual(bad,[],tab+' '+width+' '+JSON.stringify(bad))
      }
      await page.setViewportSize({width:sizes[0][0],height:sizes[0][1]})
    }
    await check('notes')
    await tap('Vortrag')
    await position(1)
    await tap('Haltebogen')
    await tap('Wiederholung Anfang')
    await tap('Wiederholung Ende')
    await page.getByLabel('Dynamik',{exact:true}).selectOption('p')
    await position(2)
    await tap('Bindebogen')
    await page.getByLabel('Zielnote der Gabel').selectOption(unison?'2':'3')
    await tap('Crescendo')
    await position(unison?4:5)
    await page.getByLabel('Dynamik',{exact:true}).selectOption('ff')
    await position(pitches.length)
    await tap('Fermate')
    if (triplets) {
      await tap('Noten')
      await tap('Triole')
      const groups=page.locator('.focus-bar [data-sign=triplet] text')
      assert.deepEqual(await groups.allTextContents(),['3'])
      await tap('Rückgängig')
      assert.equal(await groups.count(),0)
      await tap('Triole')
      await check('eighth')
      await tap('Nächster Takt')
      await tap('Position 1 · G3')
      await tap('Triole')
      await check('quarter')
      await tap('Vorheriger Takt')
      await tap('Vortrag')
    }
    await position(2)
    await check('signs')
    await tap('Fertig')
    const view=page.locator('.score-paper')
    await view.locator('.vf-notehead').first().waitFor()
    const name=theme+(mobile?'-phone':'-desk')
    const inspect=async(selector,mode)=>{
      const svg=page.locator(selector+' svg').first()
      await svg.waitFor()
      await page.screenshot({path:out+name+'-'+mode+'.png'})
      if (triplets) {
        const tuplets=await svg.locator('.vf-tuplet').count()
        assert.equal(tuplets,2)
        const bracket=await svg.locator('.vf-tuplet').first().boundingBox()
        const fermata=await svg.locator('.vf-modifiers').first().boundingBox()
        assert.ok(bracket && fermata && bracket.height>0 && bracket.y+bracket.height<fermata.y,mode+' · Fermate und Triole')
      }
      for (const mark of ['.vf-stavetie','.osmd-slur','.osmd-dynamic','.osmd-wedge','.osmd-lyrics']) {
        const box=await svg.locator(mark).first().boundingBox()
        assert.ok(box && box.width>0 && box.height>0,mark)
      }
      console.log(name,mode,'Bögen, Dynamik, Gabel und Strophen sichtbar')
    }
    await inspect('.score-paper','reader')
    await enter()
    await verifySigns()
    await tap('Vortrag')
    const pressed=async label=>assert.equal(await page.getByRole('button',{name:label,exact:true}).getAttribute('aria-pressed'),'true',label)
    await position(1)
    for (const label of ['Haltebogen','Wiederholung Anfang','Wiederholung Ende']) await pressed(label)
    assert.equal(await page.getByLabel('Dynamik',{exact:true}).inputValue(),'p')
    await position(2)
    await pressed('Bindebogen')
    await pressed('Crescendo')
    await position(pitches.length)
    await pressed('Fermate')
    await tap('Text')
    await page.screenshot({path:out+name+'-lyrics.png'})
    await tap('Fertig')
    await view.locator('.vf-notehead').first().waitFor()
    if (!mobile && theme==='light') {
      await tap('Im Takt')
      await tap('Abspielen')
      const current=page.locator('.beat-number[data-current=true]')
      for (const beat of ['1','4','1','4','1']) await current.filter({hasText:beat}).waitFor()
      await tap('Stoppen')
      await page.getByRole('button',{name:'Abspielen'}).waitFor()
    }
    await tap('Stück-Menü')
    const download=page.waitForEvent('download')
    await tap('MusicXML exportieren')
    const source=readFileSync(await (await download).path(),'utf8')
    for (const tag of ['tie','tied','slur','fermata','repeat','wedge','dynamics','lyric']) assert.ok(source.includes('<'+tag),tag)
    if (triplets) {
      assert.equal(source.match(/<time-modification>/g)?.length,6)
      assert.equal(source.match(/<tuplet type="start"/g)?.length,2)
      assert.equal(source.match(/<tuplet type="stop"/g)?.length,2)
    }
    await tap('Notenständer')
    await inspect('.stand-page','stand')
    await page.keyboard.press('Escape')
    await tap('Stück-Menü')
    await tap('Drucken / PDF')
    await page.getByRole('button',{name:'Druckdialog öffnen'}).waitFor()
    await page.emulateMedia({media:'print'})
    await inspect('.print-page','paper')
    await page.pdf({preferCSSPageSize:true,printBackground:true,path:out+name+'.pdf'})
    assert.deepEqual(errors,[])
    await page.context().close()
  }
} finally {
  await browser?.close()
  await server.close()
}

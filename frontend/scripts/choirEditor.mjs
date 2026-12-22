// Exercise a local production build with only generated scores and a fresh profile.
import assert from 'node:assert/strict'
import {mkdirSync,readFileSync} from 'node:fs'
import {chromium} from 'playwright-core'
import {preview} from 'vite'
import {sheet} from './scoreFixture.mjs'

const base='/choir-sight-trainer/'
const server=await preview({configFile:false,base,appType:'mpa',preview:{host:'localhost',port:4199}})
const url=new URL(base,server.resolvedUrls.local[0]).href
const out='node_modules/.cache/choir-'
let browser
try {
  mkdirSync('node_modules/.cache',{recursive:true})
  browser=await chromium.launch({channel:process.env.CHROME_CHANNEL||'chrome',args:['--mute-audio']})
  for(const mobile of [true,false]) for(const theme of ['light','dark']) {
    const size=mobile?{width:390,height:844}:{width:1280,height:800}
    const name=theme+(mobile?'-phone':'-desk')
    const page=await browser.newPage({colorScheme:'light',viewport:size,isMobile:mobile,hasTouch:mobile})
    const errors=[]
    page.setDefaultTimeout(10000)
    page.on('pageerror',err=>errors.push(err.message))
    page.on('request',req=>{
      if(req.url().startsWith('http')&&!req.url().startsWith(url)) errors.push(req.url())
    })
    page.on('dialog',d=>d.accept())
    const button=name=>page.getByRole('button',{name,exact:true})
    const tap=name=>button(name)[mobile?'tap':'click']()
    const snap=label=>page.screenshot({path:out+name+'-'+label+'.png'})
    async function check(tab) {
      for(const viewport of mobile?[size,{width:844,height:390},{width:320,height:568},{width:568,height:320}]:[size]) {
        await page.setViewportSize(viewport)
        await page.waitForFunction(()=>[...document.querySelectorAll('.focus-scroll')].every(row=>{
          const svg=row.querySelector('svg')
          return svg && svg.clientWidth>=row.clientWidth-1 && Math.abs(svg.clientHeight-Math.min(416,row.clientHeight))<2
        }))
        await snap(tab+'-'+viewport.width)
        await page.locator('.voice-strip').waitFor()
        const bad=await page.locator('.composer button,.voice-strip label').evaluateAll(nodes=>nodes.flatMap(node=>{
          const r=node.getBoundingClientRect()
          return r.width && (r.width<43.9||r.height<43.9||r.top<-.5||r.bottom>innerHeight+.5||
            (!node.closest('.focus-scroll')&&!node.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)))||
            (!node.closest('.focus-scroll')&&(r.left<-.5||r.right>innerWidth+.5)))?[[node.getAttribute('aria-label')||node.innerText,r.toJSON()]]:[]
        }))
        assert.deepEqual(bad,[],tab+' '+viewport.width+' '+JSON.stringify(bad))
      }
      await page.setViewportSize(size)
    }
    await page.goto(url)
    await page.evaluate(async()=>{await navigator.serviceWorker.ready})
    await page.context().setOffline(true)
    await page.reload()
    if(theme==='dark') await tap('Dunkler Modus')
    await tap('Bibliothek')
    await tap('Neues Blatt')
    await page.getByLabel('Titel',{exact:true}).fill('Morgenchor')
    await tap('SATB (4-stimmig)')
    await tap('Weiter')
    await snap('wizard')
    await tap('Weiter')
    await tap('Weiter')
    await tap('Blatt anlegen')
    const slot='Note am Taktende einsetzen'
    await button(slot).waitFor()
    assert.equal(await button('Bass').getAttribute('aria-pressed'),'true')
    for(const voice of ['Bass','Tenor','Alt','Sopran']) {
      await tap(voice)
      await tap('Halbe')
      await tap(slot)
      await tap(slot)
    }
    await tap('Bass')
    await page.getByLabel('Stimmen und Takt').selectOption({label:'Orientierung · Tenor'})
    await page.locator('.focus-bar button').first().click()
    await tap('Triole')
    await check('notes')
    await tap('Vortrag')
    await tap('Fermate')
    await check('signs')
    await tap('Text')
    await page.getByLabel('Silbe',{exact:true}).fill('La')
    await tap('Text auf alle Stimmen kopieren')
    await tap('Sopran')
    assert.equal(await page.getByLabel('Silbe',{exact:true}).inputValue(),'La')
    await check('lyrics')
    await tap('Noten')
    await tap('Takt hinzufügen')
    await tap('Fertig')
    const reader=page.locator('.score-paper .vf-notehead').first()
    await reader.waitFor()
    await tap('Im Takt')
    await tap('Lesetraining einstellen')
    await page.getByText('Stimmen mischen',{exact:true}).click()
    await page.getByLabel('Solo Bass').click()
    await page.getByLabel('Stumm Sopran').click()
    await page.getByText('Stimmen mischen',{exact:true}).click()
    const all=page.getByRole('switch',{name:'Alle Stimmen zeigen'})
    if(await all.getAttribute('aria-checked')==='false') await all.click()
    await tap('Schließen')
    await page.locator('.score-paper .vf-measure').nth(7).waitFor()
    await tap('Abspielen')
    await button('Stoppen').waitFor()
    await tap('Stoppen')
    for(const imported of [false,true]) {
      const kind=imported?'import':'new'
      if(imported) {
        await tap('Zur Bibliothek')
        await page.locator('.library input[type=file]').first().setInputFiles({
          name:'Chor.musicxml',mimeType:'application/xml',buffer:Buffer.from(sheet(4,12))})
        await reader.waitFor()
        await tap('Stück-Menü')
        await tap('Korrektur & Bleistift')
        await page.locator('.score-paper [role=button]').first().click()
        await tap('Bass')
        await page.locator('.focus-bar button').first().click()
        await tap('Triole')
        await tap('Fertig')
        await reader.waitFor()
      }
      // Reopen the stored piece, not the editor's transient copy.
      await tap('Zur Bibliothek')
      await tap(imported?'Probeblatt':'Morgenchor')
      await page.locator('.score-paper .vf-tuplet').first().waitFor()
      assert.equal(await page.locator('.score-paper .vf-measure').count(),imported?48:8)
      await snap(kind+'-reader')
      await tap('Stück-Menü')
      const download=page.waitForEvent('download')
      await tap('MusicXML exportieren')
      const xml=readFileSync(await (await download).path(),'utf8')
      assert.equal(xml.match(/<part id=/g)?.length,4)
      assert.equal(xml.match(/<time-modification>/g)?.length,3)
      if(imported) assert.equal(xml.split('<part id="P3">')[0],sheet(4,12).split('<part id="P3">')[0])
      await tap('Notenständer')
      const stand=page.locator('.stand-page svg')
      await stand.waitFor()
      const bounds=svg=>{
        const b=svg.getBBox(),v=svg.viewBox.baseVal
        return b.x>=v.x && b.y>=v.y && b.x+b.width<=v.x+v.width && b.y+b.height<=v.y+v.height &&
          svg.querySelectorAll('.osmd-staffline').length%4===0
      }
      assert.ok(await stand.evaluate(bounds))
      assert.equal(await stand.locator('.vf-tuplet').count(),1)
      await snap(kind+'-stand')
      const count=Number((await page.locator('.stand-count').innerText()).split('/')[1])
      let total=await stand.locator('.vf-measure').count()
      for(let i=2;i<=count;i++) {
        await page.keyboard.press('PageDown')
        await page.getByText(i+' / '+count,{exact:true}).waitFor()
        assert.ok(await stand.evaluate(bounds))
        total+=await stand.locator('.vf-measure').count()
      }
      assert.equal(total,imported?48:8)
      await page.keyboard.press('Escape')
      await tap('Stück-Menü')
      await tap('Drucken / PDF')
      await button('Druckdialog öffnen').waitFor()
      await page.emulateMedia({media:'print'})
      const pages=page.locator('.print-page svg')
      for(const svg of await pages.all()) assert.ok(await svg.evaluate(bounds))
      assert.equal(await pages.locator('.vf-measure').count(),imported?48:8)
      await page.pdf({preferCSSPageSize:true,printBackground:true,path:out+name+'-'+kind+'.pdf'})
      await page.emulateMedia({media:'screen'})
      await tap('Schließen')
      console.log(name,kind,'Partitur, Export, Notenständer, Druck geprüft')
    }
    assert.deepEqual(errors,[])
    await page.context().close()
  }
} finally {
  await browser?.close()
  await server.close()
}

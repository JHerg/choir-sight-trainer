// Run after npm run build. A fresh profile keeps the user's library and settings untouched.
import assert from 'node:assert/strict'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { preview } from 'vite'

const base = '/choir-sight-trainer/'
// A static host must return real files, never a successful HTML fallback for missing assets.
const server = await preview({configFile:false, base, appType:'mpa', preview:{host:'127.0.0.1',port:4188}})
const url = new URL(base,server.resolvedUrls.local[0]).href
let browser
try {
  browser = await chromium.launch({
    channel:process.env.CHROME_CHANNEL || 'chrome',
    args:['--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream','--mute-audio'],
  })
  const phone = {width:390,height:844}, stand = {width:844,height:390}
  const page = await browser.newPage({viewport:phone,isMobile:true,hasTouch:true,deviceScaleFactor:2})
  const errors = []
  page.on('pageerror', e=>errors.push(e.message))
  page.context().on('request',req=>{
    if (req.url().startsWith('http') && (!req.url().startsWith(url) || /\/(health|api)\//.test(req.url()+'/')))
      errors.push('Unerwartete Anfrage '+req.url())
  })
  page.context().on('response',resp=>{
    if (resp.status()>=400) errors.push(resp.status()+' '+resp.url())
  })
  page.setDefaultTimeout(10000)
  const button = name=>page.getByRole('button',{name,exact:true})
  const tap = name=>button(name).tap()
  const sheet = page.getByRole('dialog')
  const closed = ()=>sheet.waitFor({state:'detached'})
  async function close() {
    await tap('Schließen')
    await closed()
  }
  async function check(name, size, reading=false) {
    await page.setViewportSize(size)
    await page.evaluate(async () => {
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))
      await Promise.all(document.getAnimations().map(anim=>anim.finished.catch(()=>{})))
    })
    const metrics = await page.evaluate(()=>{
      const root = document.querySelector('.sheet') || document.body
      const tiny = [...root.querySelectorAll('button,select,summary,input[type=range]')].filter(el=>{
        const {width,height} = el.getBoundingClientRect()
        return width && height && (width < 44 || height < 44)
      }).map(el=>el.ariaLabel || el.innerText)
      const score = document.querySelector('.score-scroll')
      return {tiny, width:innerWidth, height:innerHeight, overflow:Math.max(root.scrollWidth-root.clientWidth,
        document.documentElement.scrollWidth-innerWidth), share:score?.clientHeight/innerHeight}
    })
    console.log(name, metrics.width, metrics.height, reading?Math.round(metrics.share*100)+'% Noten':'')
    if (process.env.SNAPSHOTS) await page.screenshot({path:'node_modules/.cache/'+name+'.png',scale:'css'})
    assert.deepEqual(metrics.tiny,[])
    assert.ok(metrics.overflow<=1,'Horizontaler Überlauf: '+metrics.overflow)
    if (reading) {
      assert.ok(metrics.share>=.65)
      const rect = await page.locator('.score-actions .primary').boundingBox()
      assert.ok(rect.y+rect.height<=size.height && rect.y+rect.height/2>size.height*2/3)
    }
  }

  const response = await page.goto(url)
  assert.equal(response.status(),200)
  assert.equal(await page.evaluate(()=>crossOriginIsolated),false)
  const manifestUrl = await page.locator('link[rel=manifest]').getAttribute('href')
  assert.equal(manifestUrl,base+'manifest.webmanifest')
  const manifest = await (await page.request.get(new URL(manifestUrl,url).href)).json()
  for (const key of ['start_url','id','scope']) assert.equal(manifest[key],base)
  assert.equal(await page.locator('link[rel=icon]').getAttribute('href'),base+'icons/chorraum.svg')
  assert.equal(await page.locator('.brand img').getAttribute('src'),base+'icons/chorraum.svg')
  const files = readdirSync('dist',{recursive:true}).map(f=>f.replaceAll('\\','/'))
    .filter(f=>statSync('dist/'+f).isFile())
  for (const file of files) {
    const asset = await page.request.get(new URL(file,url).href,{maxRedirects:0})
    assert.equal(asset.status(),200,file)
    assert.ok((await asset.body()).equals(readFileSync('dist/'+file)),file)
  }
  assert.ok(files.some(f=>f.includes('pitch-processor')))
  assert.equal(files.filter(f=>f.endsWith('.mxl')).length,18)
  assert.equal(files.filter(f=>/\.(mp3|m4a)$/.test(f)).length,17)
  console.log(files.length+' ausgelieferte Dateien unter '+base+' geprüft')
  assert.equal(manifest.display,'standalone')
  assert.ok(manifest.icons.some(icon=>icon.purpose==='maskable'))
  const startup = await page.locator('link[rel=apple-touch-startup-image]').evaluateAll(links=>
    links.map(link=>({src:link.getAttribute('href'),sizes:link.href.match(/(\d+x\d+)-/)[1]})))
  assert.equal(new Set(startup.map(item=>item.src)).size,48)
  const apple = await page.locator('link[rel=apple-touch-icon]').getAttribute('href')
  for (const {src,sizes} of [...manifest.icons,...startup,{src:apple,sizes:'180x180'}]) {
    assert.ok(src.startsWith(base),src)
    const png=readFileSync('dist/'+src.slice(base.length))
    assert.equal(png.readUInt32BE(16)+'x'+png.readUInt32BE(20),sizes,src)
  }
  await check('Start',phone)
  await tap('Dunkler Modus')
  await tap('Einstellungen')
  await check('Einstellungen',phone)
  const grip = await page.locator('.sheet-handle').boundingBox()
  await page.mouse.move(grip.x+48,grip.y+16)
  await page.mouse.down()
  await page.mouse.move(grip.x+48,grip.y+100,{steps:6})
  await page.mouse.up()
  await closed()
  await tap('Mikrofon starten')
  await page.locator('[data-mic="listening"]').waitFor()
  await check('Stimmcheck',phone)
  await check('Stimmcheck-quer',stand)
  await tap('Stoppen')
  await tap('Einsingen')
  await tap('Übung einstellen')
  await tap('Metronom')
  await close()
  await tap('Starten')
  await check('Metronom',stand)
  await check('Metronom-hoch',phone)
  await tap('Stoppen')
  await tap('Zurück zum Stimm-Check')
  await tap('Bibliothek')
  await tap('Noten scannen')
  await sheet.getByText(/Scan-Dienst auf deinem PC/).waitFor()
  assert.equal(await sheet.locator('input[type=file]').count(),0)
  await sheet.getByText('So scannst du neue Blätter am PC').tap()
  await check('Scan',phone)
  await check('Scan-quer',stand)
  await close()
  await tap('Noten im Netz suchen')
  await page.getByRole('searchbox').fill('Bach & Söhne')
  assert.equal(await sheet.locator('a[target="_blank"][rel="noopener noreferrer"]').count(),4)
  await check('Notensuche-quer',stand)
  await check('Notensuche',phone)
  await close()
  await page.getByText('Abend am Fluss · SATB').tap()
  await page.locator('.vf-notehead').first().waitFor()
  await tap('Im Takt')
  await tap('Lesetraining einstellen')
  await page.getByText('Stimmen mischen').tap()
  await page.getByLabel('Lautstärke Bass').scrollIntoViewIfNeeded()
  await check('Mixer',stand)
  await check('Mixer-hoch',phone)
  await tap('Solo Bass')
  await close()
  await tap('Abspielen')
  await check('Chorprobe',phone,true)
  await check('Chorprobe-quer',stand,true)
  await tap('Stoppen')
  await page.setViewportSize(phone)
  await tap('Zur Bibliothek')
  await page.locator('.piece-row').first().tap()
  await page.locator('.vf-notehead').first().waitFor()
  await tap('Stück-Menü')
  await tap('Bleistift & Lesezeichen')
  await closed()
  await page.locator('.score-paper [role=button]').first().tap()
  await check('Bleistift',phone)
  await close()
  await tap('Fertig')
  await tap('Lesetraining einstellen')
  await page.getByRole('combobox',{name:'Training',exact:true}).selectOption('sing')
  for (const name of ['Intonationskurve','Live-Notensystem']) {
    const toggle=page.getByRole('switch',{name})
    if (await toggle.getAttribute('aria-checked')==='false') await toggle.tap()
  }
  await check('Training',phone)
  await close()
  await tap('Singen')
  await page.locator('.pitch-ribbon').waitFor()
  await page.waitForFunction(()=>document.querySelector('.pitch-ribbon')?.width>300)
  await check('Singen',phone,true)
  await check('Singen-quer',stand,true)
  await check('Singen-klein',{width:320,height:568},true)
  await check('Singen-schmal',{width:568,height:320},true)
  await page.locator('.pulse-row[data-lead=false]').waitFor()
  const portraitInsets = await page.addStyleTag({content:':root { --safe-top: 47px; --safe-bottom: 34px; }'})
  await check('Singen-hoch-mit-Rand',phone,true)
  await portraitInsets.evaluate(node=>node.remove())
  const insets = await page.addStyleTag({content:':root { --safe-left: 47px; --safe-right: 47px; --safe-bottom: 21px; }'})
  await check('Singen-mit-Rand',stand,true)
  await insets.evaluate(node=>node.remove())
  await check('Singen-Desktop',{width:1280,height:800},true)
  await page.setViewportSize(phone)
  await page.locator('.result-button').waitFor({timeout:60000})
  await page.locator('.result-button').tap()
  await check('Auswertung',phone)
  await check('Auswertung-quer',stand)
  await close()

  await page.emulateMedia({reducedMotion:'reduce'})
  await tap('Lesetraining einstellen')
  assert.equal(await sheet.evaluate(el=>getComputedStyle(el).animationName),'none')
  await close()
  await page.waitForFunction(()=>navigator.serviceWorker.controller!==null)
  assert.equal(await page.evaluate(async ()=>(await navigator.serviceWorker.ready).scope),url)
  assert.equal(await page.evaluate(()=>navigator.serviceWorker.controller.scriptURL),url+'sw.js')
  await page.context().setOffline(true)
  await page.reload()
  await button('Heller Modus').waitFor()
  await check('Offline',phone)
  const missing = await page.evaluate(async files=>{
    const missing=[]
    for (const f of files) {
      try {
        const response=await fetch(f)
        if (!response.ok || !(await response.arrayBuffer()).byteLength) missing.push(f)
      } catch { missing.push(f) }
    }
    return missing
  },files.filter(f=>!/^sw\.js$|^workbox-/.test(f)))
  assert.deepEqual(missing,[])
  await tap('Mikrofon starten')
  await page.locator('[data-mic="listening"]').waitFor()
  await tap('Stoppen')
  await tap('Bibliothek')
  await page.locator('.piece-row').first().tap()
  await page.locator('.vf-notehead').first().waitFor()
  await tap('Im Takt')
  await tap('Abspielen')
  await page.locator('.pulse-row .beat-number[data-current=true]').filter({hasText:/^2$/}).waitFor()
  await tap('Stoppen')
  await tap('Zur Bibliothek')
  await tap('Noten im Netz suchen')
  await sheet.getByText(/Internetverbindung/).waitFor()
  assert.equal(await sheet.locator('a[href][target="_blank"][rel="noopener noreferrer"]').count(),4)
  assert.equal(await button('Suchen').isDisabled(),true)
  const chooser=page.waitForEvent('filechooser')
  await tap('Importieren')
  await (await chooser).setFiles('src/abend.musicxml')
  await page.locator('.vf-notehead').first().waitFor()
  await tap('Lesetraining einstellen')
  await page.getByRole('combobox',{name:'Meine Stimme'}).selectOption({label:'Sopran'})
  await close()
  await tap('Stück-Menü')
  await tap('Korrektur & Bleistift')
  await closed()
  await page.locator('.score-paper [role=button]').first().tap()
  await page.getByLabel('Text der Markierung').fill('Refrain')
  await tap('Lesezeichen')
  await closed()
  await tap('Fertig')
  await tap('Stück-Menü')
  const xmlDownload=page.waitForEvent('download')
  await tap('MusicXML exportieren')
  assert.equal((await xmlDownload).suggestedFilename(),'Abend am Fluss.musicxml')
  await tap('Seiten ergänzen')
  await page.getByText(/Scan-Dienst auf deinem PC/).waitFor()
  await page.getByRole('dialog',{name:'Seiten ergänzen'}).getByLabel('Schließen').tap()
  await page.getByRole('dialog',{name:'Seiten ergänzen'}).waitFor({state:'detached'})
  await close()
  await tap('Zur Bibliothek')
  await tap('Sicherung')
  await check('Sicherung',phone)
  // Force the download path on devices that could open a native share dialog.
  await page.evaluate(()=>Object.defineProperty(navigator,'canShare',{value:()=>false}))
  const download=page.waitForEvent('download')
  await tap('Bibliothek sichern')
  const backup=await download
  const buffer=readFileSync(await backup.path())
  const data=JSON.parse(buffer.toString())
  assert.equal(data.pieces.length,1)
  assert.equal(data.pieces[0].settings.voice,'soprano')
  assert.equal(data.pieces[0].annotations[0].label,'Refrain')
  const target=await browser.newPage({viewport:phone,isMobile:true,hasTouch:true})
  target.setDefaultTimeout(10000)
  await target.goto(url)
  await target.getByText('Bibliothek',{exact:true}).tap()
  await target.getByText('Sicherung',{exact:true}).tap()
  await target.getByText('Bibliothek sichern',{exact:true}).tap()
  await target.getByText(/Noch keine eigenen Stücke/).waitFor()
  const restore=()=>target.getByLabel('Sicherungsdatei').setInputFiles({
    name:backup.suggestedFilename(),mimeType:'application/json',buffer,
  })
  await restore()
  await target.getByText('1 neu · 0 bereits vorhanden').waitFor()
  assert.equal(await target.locator('.own-row').count(),0)
  await target.getByText('1 Stück hinzufügen').tap()
  await target.getByText(/1 Stück hinzugefügt/).waitFor()
  await restore()
  await target.getByText('0 neu · 1 bereits vorhanden').waitFor()
  await target.reload()
  await target.getByText('Bibliothek',{exact:true}).tap()
  await target.locator('.own-row .piece-row').tap()
  await target.locator('.pencil-mark').first().waitFor()
  await target.getByLabel('Stück-Menü').tap()
  await target.getByText(/Refrain/).last().waitFor()
  await target.getByLabel('Schließen').tap()
  await target.getByRole('dialog').waitFor({state:'detached'})
  await target.getByLabel('Lesetraining einstellen').tap()
  assert.equal(await target.getByRole('combobox',{name:'Meine Stimme'}).inputValue(),data.pieces[0].settings.trackId)
  await target.close()
  await close()
  for (const [name,source] of [['Chor.xml','src/abend.musicxml'],['Studie.mxl','public/exercises/1-C.mxl']]) {
    await tap('Noten scannen')
    const picker=page.waitForEvent('filechooser')
    await tap('Importieren')
    await (await picker).setFiles({name,mimeType:'application/octet-stream',buffer:readFileSync(source)})
    await page.locator('.vf-notehead').first().waitFor()
    await tap('Zur Bibliothek')
  }
  assert.equal(await page.locator('.own-row').count(),2)
  console.log('Sicherung, Wiederherstellung, Duplikatschutz und Neustart OK')
  // Synthetic words, offline import, actual OSMD glyphs in dark mode.
  const notes=['C','D','E','F'].map((step,i)=>
    '<note><pitch><step>'+step+'</step><octave>3</octave></pitch><duration>1</duration><type>quarter</type>'+
    '<lyric number="1"><syllabic>'+['begin','end','single','single'][i]+'</syllabic><text>'+['Klin','gen','hell','heut'][i]+'</text></lyric>'+
    '<lyric number="2"><syllabic>single</syllabic><text>'+['Sing','mit','uns','hier'][i]+'</text></lyric></note>').join('')
  const music='<score-partwise version="4.0"><part-list><score-part id="B"><part-name>Bass</part-name></score-part></part-list>'+
    '<part id="B"><measure number="1"><attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time>'+
    '<clef><sign>F</sign><line>4</line></clef></attributes>'+notes+'</measure></part></score-partwise>'
  await page.locator('.library input[type=file]').first().setInputFiles({
    name:'Strophen.musicxml',mimeType:'application/xml',buffer:Buffer.from(music),
  })
  const words=page.locator('.osmd-lyrics text')
  await words.first().waitFor()
  for (const [name,size] of [['Liedtext',phone],['Liedtext-quer',stand]]) {
    await check(name,size,true)
    const boxes=await words.evaluateAll(nodes=>nodes.map(node=>{
      const {top,bottom,left,right}=node.getBoundingClientRect()
      return {top,bottom,left,right,fill:getComputedStyle(node).fill}
    }))
    assert.ok(boxes.length>=8)
    assert.equal(boxes[0].fill,'rgb(237, 234, 228)')
    for (const [i,a] of boxes.entries()) for (const b of boxes.slice(i+1))
      assert.ok(a.right<=b.left || b.right<=a.left || a.bottom<=b.top || b.bottom<=a.top,'Überlappende Silben')
  }
  await tap('Lesetraining einstellen')
  await page.getByRole('switch',{name:'Text anzeigen'}).tap()
  await close()
  await words.first().waitFor({state:'detached'})
  await page.locator('.vf-notehead').first().waitFor()
  console.log('Zwei Strophen, Kontrast, Abstände und Ausblenden OK')
  assert.deepEqual(errors,[])
  console.log('Offline-Start, Darstellung und Notenblatt OK')
} finally {
  await browser?.close()
  await server.close()
}

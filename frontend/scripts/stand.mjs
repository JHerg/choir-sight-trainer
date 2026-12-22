// Run after npm run build. Use synthetic scores and a fresh, offline browser profile.
import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { preview } from 'vite'

import { sheet } from './scoreFixture.mjs'

const touchSizes=[[390,844],[844,390],[1180,820]]
const base='/choir-sight-trainer/'
const server=await preview({configFile:false,base,appType:'mpa',preview:{host:'localhost',port:4196}})
const url=new URL(base,server.resolvedUrls.local[0]).href
let browser
try {
  mkdirSync('node_modules/.cache',{recursive:true})
  browser=await chromium.launch({channel:process.env.CHROME_CHANNEL||'chrome'})
  for (const mobile of [true,false]) for (const theme of ['light','dark']) for (const parts of [1,4]) {
    const bars=parts===1?4:48
    const name='stand-'+theme+'-'+parts
    const sizes=mobile?touchSizes:[[1440,900]]
    const viewport={width:sizes[0][0],height:sizes[0][1]}
    const page=await browser.newPage({colorScheme:'light',viewport,isMobile:mobile,hasTouch:mobile})
    const errors=[]
    page.setDefaultTimeout(15000)
    page.on('pageerror',err=>errors.push(err.message))
    page.context().on('request',req=>{
      if (req.url().startsWith('http')&&!req.url().startsWith(url)) errors.push(req.url())
    })
    const tap=label=>page.getByRole('button',{name:label,exact:true})[mobile?'tap':'click']()
    const point=(x,y)=>mobile?page.touchscreen.tap(x,y):page.mouse.click(x,y)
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
      if (await all.getAttribute('aria-checked')==='false') await all.click()
      await tap('Schließen')
      await page.getByRole('dialog').waitFor({state:'detached'})
    }
    await page.locator('.score-paper .vf-measure').nth(bars*parts-1).waitFor()
    const scroll=page.locator('.score-scroll')
    const before=await scroll.evaluate(el=>{el.scrollTop=210;return el.scrollTop})
    await tap('Stück-Menü')
    await tap('Notenständer')
    const svg=page.locator('.stand-page svg')
    const count=page.locator('.stand-count')
    await svg.waitFor()
    const turn=async key=>{await page.keyboard.press(key)}
    let anchor=1
    for (const [width,height] of sizes) {
      const changed=page.viewportSize().width!==width
      if (changed) {
        const old=await svg.elementHandle()
        await page.setViewportSize({width,height})
        await page.waitForFunction(node=>!node.isConnected,old)
      }
      const restored=Number((await count.innerText()).split('/')[0])
      await turn('Home')
      const total=Number((await count.innerText()).split('/')[1])
      console.log(name,width,height,total,'Seiten')
      assert.ok(parts===4?total>1:total===1)
      let measures=0
      for (let i=1;i<=total;i++) {
        await page.getByText(i+' / '+total,{exact:true}).waitFor()
        const result=await svg.evaluate(node=>{
          const frame=document.querySelector('.music-stand')
          const area=node.getBoundingClientRect()
          const box=node.getBBox(),view=node.viewBox.baseVal
          if (box.x<view.x || box.y<view.y || box.x+box.width>view.x+view.width || box.y+box.height>view.y+view.height)
            throw Error('System beschnitten')
          if (area.top<0 || area.left<0 || area.right>innerWidth || area.bottom>innerHeight ||
              frame.scrollHeight>frame.clientHeight || frame.scrollWidth>frame.clientWidth) throw Error('Überlauf')
          const ink=getComputedStyle(frame).color
          if (ink!==getComputedStyle(node.querySelector('.osmd-lyrics text')).fill) throw Error('Liedtextfarbe')
          return {lines:node.querySelectorAll('.osmd-staffline').length,bars:node.querySelectorAll('.vf-measure').length,ink}
        })
        assert.equal(result.ink,theme==='light'?'rgb(28, 30, 33)':'rgb(237, 234, 228)')
        assert.ok(result.lines>0 && result.lines%parts===0)
        if (changed && restored===i) assert.ok(measures/parts<anchor && anchor<=(measures+result.bars)/parts)
        if (i===total) anchor=1+measures/parts
        measures+=result.bars
        if (i===1) await page.screenshot({path:'node_modules/.cache/'+name+'-'+width+'.png'})
        if (i<total) await turn('PageDown')
      }
      assert.equal(measures,bars*parts)
      await point(width/2,height/2)
      await page.getByRole('button',{name:'Beenden'}).waitFor()
      assert.ok(await page.locator('.stand-bar button').evaluateAll(nodes=>nodes.every(node=>{
        const r=node.getBoundingClientRect()
        return r.width>=44 && r.height>=44 && r.right<=innerWidth && r.bottom<=innerHeight
      })))
      if (width===390) await page.screenshot({path:'node_modules/.cache/'+name+'-hud.png'})
      await point(width/2,height/2)
      await point(50,height/2)
      assert.equal(await count.innerText(),Math.max(total-1,1)+' / '+total)
      await point(width-50,height/2)
      assert.equal(await count.innerText(),total+' / '+total)
    }
    if (mobile) {
      const old=await svg.elementHandle()
      await page.setViewportSize(viewport)
      await page.waitForFunction(node=>!node.isConnected,old)
    }
    await turn('Escape')
    await page.locator('.music-stand').waitFor({state:'detached'})
    await page.waitForFunction(top=>document.querySelector('.score-scroll').scrollTop===top,before)
    assert.equal(await page.evaluate(()=>document.documentElement.dataset.theme),theme)
    assert.deepEqual(errors,[])
    await page.context().close()
  }
} finally {
  await browser?.close()
  await server.close()
}

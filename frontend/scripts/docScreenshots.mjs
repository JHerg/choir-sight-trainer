// Reproducible v1.23.0 documentation screenshots for docs/bilder/*.webp.
// Run after `npm run build` inside frontend/: `npm run docs:shots`.
// Uses exclusively the built-in demo piece ("Abend am Fluss") and neutral
// fictional dummy pieces — zero copyrighted material.
import { createServer } from 'node:http'
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { extname, join, resolve } from 'node:path'
import { chromium } from 'playwright-core'

const frontendDir = resolve(import.meta.dirname, '..')
const distDir = join(frontendDir, 'dist')
const outDir = resolve(frontendDir, '..', 'docs', 'bilder')
mkdirSync(outDir, { recursive: true })

if (!existsSync(join(distDir, 'index.html'))) {
  throw new Error('frontend/dist fehlt. Bitte zuerst `npm run build` im Ordner frontend/ ausführen.')
}

const chromeCandidates = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
]
const executablePath = chromeCandidates.find(p => existsSync(p))

function makeMorgenliedXml() {
  const note = (step, octave, v1, v2) =>
    `<note><pitch><step>${step}</step><octave>${octave}</octave></pitch><duration>2</duration><voice>1</voice><type>half</type>` +
    (v1 ? `<lyric number="1"><text>${v1}</text></lyric>` : '') +
    (v2 ? `<lyric number="2"><text>${v2}</text></lyric>` : '') +
    `</note>`

  const bars = [
    `<measure number="1"><attributes><divisions>1</divisions><key><fifths>-1</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line><clef-octave-change>-1</clef-octave-change></clef></attributes>` +
      `<note><rest measure="yes"/><duration>4</duration><voice>1</voice></note></measure>`,
    `<measure number="2"><barline location="left"><bar-style>heavy-light</bar-style><repeat direction="forward"/></barline>` +
      note('F', 3, '1. Still', '2. Hell') + note('A', 3, 'ruht', 'klingt') + `</measure>`,
    `<measure number="3">` +
      note('C', 4, 'das', 'der') + note('A', 3, 'Tal', 'Tag') + `</measure>`,
    `<measure number="4"><attributes><clef><sign>F</sign><line>4</line></clef></attributes>` +
      note('G', 2, 'im', 'im') + note('C', 3, 'Klang', 'Chor') + `</measure>`,
    `<measure number="5"><barline location="left"><ending number="1" type="start"/></barline>` +
      note('A', 2, 'und', 'und') + note('G', 2, 'zieht', 'weckt') + `</measure>`,
    `<measure number="6">` +
      note('F', 2, 'weit', 'neu') + note('C', 3, 'hin', 'auf') +
      `<barline location="right"><bar-style>light-heavy</bar-style><ending number="1" type="stop"/><repeat direction="backward"/></barline></measure>`,
    `<measure number="7"><barline location="left"><ending number="2" type="start"/></barline>` +
      note('C', 3, 'froh', 'froh') + note('F', 2, 'aus', 'aus') +
      `<barline location="right"><ending number="2" type="discontinue"/></barline></measure>`,
    `<measure number="8"><attributes><clef><sign>G</sign><line>2</line><clef-octave-change>-1</clef-octave-change></clef></attributes>` +
      note('F', 3, '3. Nun', '') + note('A', 3, 'klingt', '') + `</measure>`,
  ]

  return `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <work><work-title>Morgenlied im Tal</work-title></work>
  <part-list><score-part id="P1"><part-name>Bass</part-name></score-part></part-list>
  <part id="P1">${bars.join('')}</part>
</score-partwise>`
}

function makeAbendliedMultiPageXml() {
  const melody = [
    ['C', 5, '1. Still', '2. Warm'], ['D', 5, 'ruht', 'scheint'],
    ['E', 5, 'der', 'das'], ['C', 5, 'See', 'Licht'],
    ['F', 5, 'im', 'weit'], ['E', 5, 'A-', 'ü-'],
    ['D', 5, 'bend-', 'berm'], ['C', 5, 'glanz,', 'Land,'],
    ['E', 5, 'sanft', 'hell'], ['F', 5, 'weht', 'klingt'],
    ['G', 5, 'der', 'ein'], ['E', 5, 'Wind', 'Lied'],
    ['D', 5, 'durch', 'von'], ['C', 5, 'Wald', 'Hand'],
    ['D', 5, 'und', 'zu'], ['C', 5, 'Tal.', 'Hand.'],
  ]
  const measures = []
  for (let i = 0; i < 24; i++) {
    const a = melody[(i * 2) % melody.length]
    const b = melody[(i * 2 + 1) % melody.length]
    const attrs = i === 0
      ? '<attributes><divisions>1</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>'
      : ''
    const isRefrain = i >= 12
    const lyricA = isRefrain
      ? `<lyric number="1"><text>${a[2].replace(/^\d\.\s*/, '')}</text></lyric>`
      : `<lyric number="1"><text>${a[2]}</text></lyric><lyric number="2"><text>${a[3]}</text></lyric>`
    const lyricB = isRefrain
      ? `<lyric number="1"><text>${b[2]}</text></lyric>`
      : `<lyric number="1"><text>${b[2]}</text></lyric><lyric number="2"><text>${b[3]}</text></lyric>`
    measures.push(
      `<measure number="${i + 1}">${attrs}` +
      `<note><pitch><step>${a[0]}</step><octave>${a[1]}</octave></pitch><duration>2</duration><voice>1</voice><type>half</type>${lyricA}</note>` +
      `<note><pitch><step>${b[0]}</step><octave>${b[1]}</octave></pitch><duration>2</duration><voice>1</voice><type>half</type>${lyricB}</note>` +
      `</measure>`,
    )
  }
  return `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <work><work-title>Abendlied am See</work-title></work>
  <part-list><score-part id="P1"><part-name>Sopran</part-name></score-part></part-list>
  <part id="P1">${measures.join('')}</part>
</score-partwise>`
}

function makeWintersternSixEightXml() {
  const measures = []
  const pairs = [
    ['G', 2, 'Still', 'C', 3, 'scheint'],
    ['B', 2, 'ein', 'A', 2, 'Stern'],
    ['G', 2, 'weit', 'A', 2, 'hoch'],
    ['B', 2, 'im', 'C', 3, 'Raum.'],
    ['C', 3, 'Leis', 'B', 2, 'singt'],
    ['A', 2, 'der', 'G', 2, 'Chor'],
  ]
  for (let i = 0; i < pairs.length; i++) {
    const [s1, o1, t1, s2, o2, t2] = pairs[i]
    const attrs = i === 0
      ? '<attributes><divisions>2</divisions><key><fifths>1</fifths></key><time><beats>6</beats><beat-type>8</beat-type></time><clef><sign>F</sign><line>4</line></clef></attributes>'
      : ''
    measures.push(
      `<measure number="${i + 1}">${attrs}` +
      `<note><pitch><step>${s1}</step><octave>${o1}</octave></pitch><duration>3</duration><voice>1</voice><type>quarter</type><dot/><lyric number="1"><text>${t1}</text></lyric></note>` +
      `<note><pitch><step>${s2}</step><octave>${o2}</octave></pitch><duration>3</duration><voice>1</voice><type>quarter</type><dot/><lyric number="1"><text>${t2}</text></lyric></note>` +
      `</measure>`,
    )
  }
  return `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <work><work-title>Winterstern</work-title></work>
  <part-list><score-part id="P1"><part-name>Bass</part-name></score-part></part-list>
  <part id="P1">${measures.join('')}</part>
</score-partwise>`
}

function makeFriedensgrussMultiRestXml() {
  return `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <work><work-title>Friedensgruß</work-title></work>
  <part-list><score-part id="P1"><part-name>Sopran</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>1</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
      <note><pitch><step>G</step><octave>5</octave></pitch><duration>2</duration><voice>1</voice><type>half</type><lyric number="1"><text>Frie-</text></lyric></note>
      <note><pitch><step>F</step><octave>5</octave></pitch><duration>2</duration><voice>1</voice><type>half</type><lyric number="1"><text>de</text></lyric></note>
    </measure>
    <measure number="2">
      <note><pitch><step>E</step><octave>5</octave></pitch><duration>2</duration><voice>1</voice><type>half</type><lyric number="1"><text>sei</text></lyric></note>
      <note><pitch><step>D</step><octave>5</octave></pitch><duration>2</duration><voice>1</voice><type>half</type><lyric number="1"><text>mit</text></lyric></note>
    </measure>
    <measure number="3">
      <note><pitch><step>C</step><octave>5</octave></pitch><duration>2</duration><voice>1</voice><type>half</type><lyric number="1"><text>dir</text></lyric></note>
      <note><pitch><step>D</step><octave>5</octave></pitch><duration>2</duration><voice>1</voice><type>half</type><lyric number="1"><text>und</text></lyric></note>
    </measure>
    <measure number="4">
      <note><pitch><step>E</step><octave>5</octave></pitch><duration>4</duration><voice>1</voice><type>whole</type><lyric number="1"><text>mir.</text></lyric></note>
    </measure>
    <measure number="5"><note><rest measure="yes"/><duration>4</duration><voice>1</voice></note></measure>
    <measure number="6"><note><rest measure="yes"/><duration>4</duration><voice>1</voice></note></measure>
    <measure number="7"><note><rest measure="yes"/><duration>4</duration><voice>1</voice></note></measure>
    <measure number="8"><note><rest measure="yes"/><duration>4</duration><voice>1</voice></note></measure>
    <measure number="9"><note><rest measure="yes"/><duration>4</duration><voice>1</voice></note></measure>
    <measure number="10"><note><rest measure="yes"/><duration>4</duration><voice>1</voice></note></measure>
  </part>
</score-partwise>`
}

const pieceAbendlied = { id: 'sheet:doc-abendlied', title: 'Abendlied am See', xml: makeAbendliedMultiPageXml(), builtIn: false }
const pieceMorgenlied = { id: 'sheet:doc-morgenlied', title: 'Morgenlied im Tal', xml: makeMorgenliedXml(), builtIn: false }
const pieceWinterstern = { id: 'sheet:doc-winterstern', title: 'Winterstern', xml: makeWintersternSixEightXml(), builtIn: false }
const pieceFrieden = { id: 'sheet:doc-frieden', title: 'Friedensgruß', xml: makeFriedensgrussMultiRestXml(), builtIn: false }

const setlistWeihnacht = {
  id: 'setlist:doc-weihnacht',
  name: 'Weihnachtskonzert',
  date: '2027-12-19',
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-20T10:00:00.000Z',
  items: [
    { pieceId: pieceAbendlied.id, verses: null },
    { pieceId: 'demo:abend', verses: null },
    { pieceId: pieceMorgenlied.id, verses: null },
    { pieceId: pieceWinterstern.id, verses: null },
  ],
}

const setlistSommer = {
  id: 'setlist:doc-sommer',
  name: 'Sommerkonzert',
  date: '2025-07-06',
  createdAt: '2025-06-01T10:00:00.000Z',
  updatedAt: '2025-07-01T10:00:00.000Z',
  items: [
    { pieceId: pieceFrieden.id, verses: null },
    { pieceId: pieceMorgenlied.id, verses: null },
  ],
}

const importSamplePayload = {
  format: 'chorraum-setlist',
  formatVersion: 1,
  exportedAt: '2026-12-28T10:00:00.000Z',
  setlist: {
    id: 'setlist:doc-import-probe',
    name: 'Weihnachtskonzert',
    date: '2027-12-19',
    items: [
      { pieceId: pieceAbendlied.id },
      { pieceId: 'sheet:doc-neu-licht' },
      { pieceId: pieceWinterstern.id },
      { pieceId: pieceFrieden.id },
    ],
  },
  pieces: [
    { id: pieceAbendlied.id, title: 'Abendlied am See', xml: pieceAbendlied.xml, contentHash: '0000000000000000' },
    { id: 'sheet:doc-neu-licht', title: 'Lichter in der Nacht', xml: pieceMorgenlied.xml.replace('Morgenlied im Tal', 'Lichter in der Nacht'), contentHash: '0000000000000001' },
    { id: pieceWinterstern.id, title: 'Winterstern', xml: pieceWinterstern.xml, contentHash: '0000000000000002' },
    { id: pieceFrieden.id, title: 'Friedensgruß', xml: pieceFrieden.xml, contentHash: '0000000000000003' },
  ],
}

const mimeTypes = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.woff2': 'font/woff2',
  '.xml': 'application/xml; charset=utf-8',
}

const server = createServer((req, res) => {
  const urlPath = decodeURIComponent((req.url || '/').split('?')[0])
    .replace(/^\/choir-sight-trainer/, '') || '/'
  let filePath = join(distDir, urlPath === '/' ? 'index.html' : urlPath)
  if (!existsSync(filePath) || statSync(filePath).isDirectory()) {
    filePath = join(distDir, 'index.html')
  }
  res.writeHead(200, { 'Content-Type': mimeTypes[extname(filePath)] || 'application/octet-stream' })
  res.end(readFileSync(filePath))
})

/**
 * Capture a crisp WebP screenshot with optional numbered callout badges positioned in CSS viewport pixels.
 * Badges are rendered onto the high-res canvas with clear contrast and never obscure button text.
 */
async function saveWebp(page, fileName, { maxWidth = 840, quality = 0.78, badges = [], clip } = {}) {
  const pngBuffer = await page.screenshot({ type: 'png', ...(clip ? { clip } : {}) })
  const dataUrl = `data:image/png;base64,${pngBuffer.toString('base64')}`
  const dpr = await page.evaluate(() => window.devicePixelRatio || 2)
  const webpBase64 = await page.evaluate(async ({ dataUrl, maxWidth, quality, badges, dpr, clipOffset }) => {
    const img = new Image()
    img.src = dataUrl
    await img.decode()
    const scale = img.naturalWidth > maxWidth ? maxWidth / img.naturalWidth : 1
    const w = Math.round(img.naturalWidth * scale)
    const h = Math.round(img.naturalHeight * scale)
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext('2d')
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(img, 0, 0, w, h)

    for (const b of badges) {
      const cx = (b.x - clipOffset.x) * dpr * scale
      const cy = (b.y - clipOffset.y) * dpr * scale
      const r = (b.r ?? 15) * dpr * scale
      ctx.save()
      ctx.shadowColor = 'rgba(15, 23, 42, 0.28)'
      ctx.shadowBlur = 5 * scale * dpr
      ctx.shadowOffsetY = 1.5 * scale * dpr
      ctx.beginPath()
      ctx.arc(cx, cy, r, 0, Math.PI * 2)
      ctx.fillStyle = b.dark ? '#60A5FA' : '#1B365D'
      ctx.fill()
      ctx.restore()

      ctx.beginPath()
      ctx.arc(cx, cy, r, 0, Math.PI * 2)
      ctx.lineWidth = Math.max(2, 2.2 * dpr * scale)
      ctx.strokeStyle = b.dark ? '#0F172A' : '#FFFFFF'
      ctx.stroke()

      ctx.fillStyle = b.dark ? '#0B1220' : '#FFFFFF'
      ctx.font = `700 ${Math.round(r * 1.18)}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText(String(b.num), cx, cy + 0.5 * scale * dpr)
    }

    const encoded = canvas.toDataURL('image/webp', quality)
    return encoded.slice(encoded.indexOf(',') + 1)
  }, { dataUrl, maxWidth, quality, badges, dpr, clipOffset: clip ? { x: clip.x, y: clip.y } : { x: 0, y: 0 } })
  const outPath = join(outDir, fileName)
  const outBuf = Buffer.from(webpBase64, 'base64')
  writeFileSync(outPath, outBuf)
  console.log(`saved ${fileName} (${(outBuf.length / 1024).toFixed(1)} kB)`)
  return outBuf.length
}

async function saveComparisonWebp(page, pngLeft, pngRight, fileName, { maxWidth = 920, quality = 0.8 } = {}) {
  const leftUrl = `data:image/png;base64,${pngLeft.toString('base64')}`
  const rightUrl = `data:image/png;base64,${pngRight.toString('base64')}`
  const webpBase64 = await page.evaluate(async ({ leftUrl, rightUrl, maxWidth, quality }) => {
    const load = src => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src })
    const [imgL, imgR] = await Promise.all([load(leftUrl), load(rightUrl)])
    const pad = 28
    const gap = 24
    const labelH = 56
    const panelW = Math.floor((maxWidth - pad * 2 - gap) / 2)
    const panelH = Math.round(panelW * (imgL.naturalHeight / imgL.naturalWidth))
    const canvas = document.createElement('canvas')
    canvas.width = maxWidth
    canvas.height = pad + labelH + panelH + pad
    const ctx = canvas.getContext('2d')
    ctx.fillStyle = '#F7F5F0'
    ctx.fillRect(0, 0, canvas.width, canvas.height)

    const drawPanel = (img, x, title, accent) => {
      ctx.fillStyle = accent ? '#1B365D' : '#4A4945'
      ctx.font = '700 22px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText(title, x + panelW / 2, pad + labelH / 2 - 4)

      ctx.save()
      ctx.fillStyle = '#FBF9F5'
      ctx.strokeStyle = accent ? '#1B365D' : '#D9D4C9'
      ctx.lineWidth = accent ? 2.5 : 1.5
      ctx.beginPath()
      ctx.roundRect(x, pad + labelH, panelW, panelH, 14)
      ctx.fill()
      ctx.clip()
      ctx.imageSmoothingEnabled = true
      ctx.imageSmoothingQuality = 'high'
      ctx.drawImage(img, x, pad + labelH, panelW, panelH)
      ctx.restore()

      ctx.beginPath()
      ctx.roundRect(x, pad + labelH, panelW, panelH, 14)
      ctx.strokeStyle = accent ? '#1B365D' : '#D9D4C9'
      ctx.lineWidth = accent ? 2.5 : 1.5
      ctx.stroke()
    }

    drawPanel(imgL, pad, 'Normal (100 %)', false)
    drawPanel(imgR, pad + panelW + gap, 'Sehr groß (150 %) + Liedtext: Groß', true)

    const encoded = canvas.toDataURL('image/webp', quality)
    return encoded.slice(encoded.indexOf(',') + 1)
  }, { leftUrl, rightUrl, maxWidth, quality })
  const outPath = join(outDir, fileName)
  const outBuf = Buffer.from(webpBase64, 'base64')
  writeFileSync(outPath, outBuf)
  console.log(`saved ${fileName} (${(outBuf.length / 1024).toFixed(1)} kB)`)
  return outBuf.length
}

try {
  await new Promise(r => server.listen(0, '127.0.0.1', r))
  const { port } = server.address()
  const baseUrl = `http://127.0.0.1:${port}/`
  const browser = await chromium.launch({
    headless: true,
    ...(executablePath ? { executablePath } : {}),
  })

  async function openSeeded(viewport, { theme = 'light', extraIdb = {}, includeSetlists = true } = {}) {
    const context = await browser.newContext({ viewport, deviceScaleFactor: 2, colorScheme: theme })
    const page = await context.newPage()
    await page.addInitScript((t) => {
      localStorage.setItem('theme', t)
    }, theme)
    await page.goto(baseUrl, { waitUntil: 'networkidle' })
    await page.evaluate(async ({ pieces, setlists, theme, extraIdb, includeSetlists }) => {
      localStorage.setItem('theme', theme)
      await new Promise((res, rej) => {
        const req = indexedDB.open('keyval-store')
        req.onupgradeneeded = () => {
          if (!req.result.objectStoreNames.contains('keyval')) req.result.createObjectStore('keyval')
        }
        req.onsuccess = () => {
          const db = req.result
          const tx = db.transaction('keyval', 'readwrite')
          const st = tx.objectStore('keyval')
          st.clear()
          for (const p of pieces) st.put(p, p.id)
          if (includeSetlists) st.put(setlists, 'choir-setlists-v1')
          st.put(theme, 'choir-theme-v1')
          st.put([
            { id: 'bm-ref', measure: 13, type: 'bookmark', label: 'Refrain' },
            { id: 'bm-end', measure: 21, type: 'bookmark', label: 'Schluss' },
          ], 'marks:sheet:doc-abendlied')
          for (const [k, v] of Object.entries(extraIdb)) st.put(v, k)
          tx.oncomplete = () => { db.close(); res() }
          tx.onerror = () => rej(tx.error)
        }
        req.onerror = () => rej(req.error)
      })
    }, {
      pieces: [pieceAbendlied, pieceMorgenlied, pieceWinterstern, pieceFrieden],
      setlists: [setlistWeihnacht, setlistSommer],
      theme,
      extraIdb,
      includeSetlists,
    })
    await page.reload({ waitUntil: 'networkidle' })
    await page.waitForSelector('nav', { timeout: 15000 })
    await page.waitForTimeout(250)
    return { context, page }
  }

  // 1) probenraum.webp — Home with Auftrittskarte (768x900 tablet portrait) + Badges ① ②
  {
    const { context, page } = await openSeeded({ width: 768, height: 900 })
    await page.waitForSelector('.concert-launch')
    const b1 = await page.locator('.concert-launch').boundingBox()
    const b2 = await page.locator('.room-section-head .room-library-btn').first().boundingBox()
    await saveWebp(page, 'probenraum.webp', {
      maxWidth: 780,
      quality: 0.78,
      badges: [
        { num: 1, x: b1.x + b1.width - 14, y: b1.y - 4, r: 16 },
        { num: 2, x: b2.x - 16, y: b2.y + b2.height / 2, r: 15 },
      ],
    })
    await context.close()
  }

  // 2) auftritte-uebersicht.webp — Reiter Auftritte (768x860) + Badges ① ② ③
  {
    const { context, page } = await openSeeded({ width: 768, height: 860 })
    await page.getByRole('button', { name: 'Bibliothek', exact: true }).click()
    await page.getByRole('button', { name: 'Auftritte', exact: true }).click()
    await page.waitForSelector('.setlist-card-stand')
    await page.waitForTimeout(200)
    const bStand = await page.locator('.setlist-card-stand').first().boundingBox()
    const bImport = await page.getByRole('button', { name: 'Mappe importieren' }).boundingBox()
    const bBackup = await page.getByRole('button', { name: 'Sicherung' }).boundingBox()
    await saveWebp(page, 'auftritte-uebersicht.webp', {
      maxWidth: 780,
      quality: 0.78,
      badges: [
        { num: 1, x: bStand.x + bStand.width / 2, y: bStand.y - 14, r: 15 },
        { num: 2, x: bImport.x - 18, y: bImport.y + bImport.height / 2, r: 15 },
        { num: 3, x: bBackup.x - 18, y: bBackup.y + bBackup.height / 2, r: 15 },
      ],
    })
    await context.close()
  }

  // 3) mappe-detail.webp — Geöffnete Mappen-Detailansicht mit Notenständer-Button (768x860)
  {
    const { context, page } = await openSeeded({ width: 768, height: 860 })
    await page.getByRole('button', { name: 'Bibliothek', exact: true }).click()
    await page.getByRole('button', { name: 'Auftritte', exact: true }).click()
    await page.locator('.setlist-card-open').first().click()
    await page.waitForSelector('.setlist-detail-stand')
    await page.waitForTimeout(200)
    const bStand = await page.locator('.setlist-detail-stand').boundingBox()
    const bShare = await page.getByRole('button', { name: 'Teilen' }).boundingBox()
    await saveWebp(page, 'mappe-detail.webp', {
      maxWidth: 780,
      quality: 0.78,
      badges: [
        { num: 1, x: bStand.x + bStand.width + 18, y: bStand.y + bStand.height / 2, r: 15 },
        { num: 2, x: bShare.x - 18, y: bShare.y + bShare.height / 2, r: 15 },
      ],
    })
    await context.close()
  }

  // 4) mappe-import-vorschau.webp — Vorschau-Sheet „Auftrittsmappe hinzufügen“ (440x820) + Badges ① ② ③
  {
    const { context, page } = await openSeeded({ width: 440, height: 820 }, { includeSetlists: false })
    await page.getByRole('button', { name: 'Bibliothek', exact: true }).click()
    await page.getByRole('button', { name: 'Auftritte', exact: true }).click()
    await page.waitForSelector('.setlists-overview')
    await page.locator('input[aria-label="Auftrittsmappe importieren"]').setInputFiles({
      name: 'Weihnachtskonzert.chorraum-mappe.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(importSamplePayload), 'utf8'),
    })
    await page.waitForSelector('[role="dialog"] .setlist-import-list')
    await page.waitForTimeout(250)
    const bList = await page.locator('.setlist-import-list').boundingBox()
    const bAdd = await page.locator('[role="dialog"] button.primary').boundingBox()
    const bCancel = await page.locator('[role="dialog"] button.version-cancel').boundingBox()
    await saveWebp(page, 'mappe-import-vorschau.webp', {
      maxWidth: 560,
      quality: 0.78,
      badges: [
        { num: 1, x: bList.x + bList.width - 14, y: bList.y - 10, r: 14 },
        { num: 2, x: bAdd.x + bAdd.width - 16, y: bAdd.y + 4, r: 14 },
        { num: 3, x: bCancel.x + bCancel.width / 2 + 78, y: bCancel.y + bCancel.height / 2, r: 14 },
      ],
    })
    await context.close()
  }

  // 5) lieder-bibliothek.webp — Reiter Lieder mit offenem A–Z-Raster (768x860)
  {
    const { context, page } = await openSeeded({ width: 768, height: 860 })
    await page.getByRole('button', { name: 'Bibliothek', exact: true }).click()
    await page.waitForSelector('.library')
    await page.getByRole('button', { name: /Buchstabenfilter A–Z/ }).click()
    await page.waitForSelector('.az-grid')
    await page.waitForTimeout(200)
    await saveWebp(page, 'lieder-bibliothek.webp', { maxWidth: 780, quality: 0.78 })
    await context.close()
  }

  // 6) uebungen-reiter.webp — Reiter Übungen inkl. Beispielstück Abend am Fluss (768x940)
  {
    const { context, page } = await openSeeded({ width: 768, height: 940 })
    await page.locator('nav button', { hasText: 'Bibliothek' }).click()
    await page.getByRole('button', { name: 'Übungen', exact: true }).click()
    await page.waitForSelector('.library-exercises')
    await page.waitForTimeout(200)
    await saveWebp(page, 'uebungen-reiter.webp', { maxWidth: 780, quality: 0.78 })
    await context.close()
  }

  // 7) notenstaender.webp — Grundansicht mit Kopfzeile & Leiste (768x1024) + Badges ①–⑤
  {
    const { context, page } = await openSeeded({ width: 768, height: 1024 }, {
      extraIdb: {
        'choir-stand-v1': {
          scale: 130, hintSeen: true, unrollVerses: false, fillEmptyRepeatLyrics: false,
          largeLyrics: false, allMeasureNumbers: false, showCounts: false, countGranularity: 'coarse',
        },
      },
    })
    await page.locator('.concert-launch').click()
    await page.waitForSelector('.stand-page svg', { timeout: 20000 })
    await page.waitForTimeout(450)
    await page.mouse.click(384, 512)
    await page.waitForSelector('.stand-bar[data-open="true"]')
    await page.waitForTimeout(250)
    const bHeadPage = await page.locator('.stand-head-page').boundingBox()
    const bNext = await page.getByRole('button', { name: 'Weiter' }).boundingBox()
    const bSetlist = await page.locator('.stand-setlist').boundingBox()
    const bAnsicht = await page.locator('.stand-verse-btn').boundingBox()
    const bWake = await page.getByRole('switch', { name: 'Display wach halten' }).boundingBox()
    await saveWebp(page, 'notenstaender.webp', {
      maxWidth: 820,
      quality: 0.78,
      badges: [
        { num: 1, x: bHeadPage.x - 20, y: bHeadPage.y + bHeadPage.height / 2, r: 14 },
        { num: 2, x: bNext.x + bNext.width / 2, y: bNext.y - 22, r: 14 },
        { num: 3, x: bSetlist.x + bSetlist.width / 2, y: bSetlist.y - 22, r: 14 },
        { num: 4, x: bAnsicht.x + bAnsicht.width / 2, y: bAnsicht.y - 22, r: 14 },
        { num: 5, x: bWake.x + bWake.width / 2, y: bWake.y - 22, r: 14 },
      ],
    })
    await context.close()
  }

  // 8) notenstaender-ansicht-hell.webp — Menü Ansicht geöffnet (Hell, 768x1024)
  {
    const { context, page } = await openSeeded({ width: 768, height: 1024 }, {
      theme: 'light',
      extraIdb: {
        'choir-stand-v1': {
          scale: 120, hintSeen: true, unrollVerses: true, fillEmptyRepeatLyrics: false,
          largeLyrics: false, allMeasureNumbers: true, showCounts: true, countGranularity: 'coarse',
        },
      },
    })
    await page.locator('.concert-launch').click()
    await page.waitForSelector('.stand-page svg', { timeout: 20000 })
    await page.waitForTimeout(450)
    await page.mouse.click(384, 512)
    await page.locator('.stand-verse-btn').click()
    await page.waitForSelector('.stand-verse-popover')
    await page.waitForTimeout(250)
    await saveWebp(page, 'notenstaender-ansicht-hell.webp', { maxWidth: 800, quality: 0.78 })
    await context.close()
  }

  // 9) notenstaender-ansicht-dunkel.webp — Menü Ansicht geöffnet (Dunkel für abends, 768x1024)
  {
    const { context, page } = await openSeeded({ width: 768, height: 1024 }, {
      theme: 'dark',
      extraIdb: {
        'choir-stand-v1': {
          scale: 120, hintSeen: true, unrollVerses: false, fillEmptyRepeatLyrics: false,
          largeLyrics: true, allMeasureNumbers: false, showCounts: false, countGranularity: 'coarse',
        },
      },
    })
    await page.locator('.concert-launch').click()
    await page.waitForSelector('.stand-page svg', { timeout: 20000 })
    await page.waitForTimeout(450)
    await page.mouse.click(384, 512)
    await page.locator('.stand-verse-btn').click()
    await page.waitForSelector('.stand-verse-popover')
    await page.waitForTimeout(250)
    await saveWebp(page, 'notenstaender-ansicht-dunkel.webp', { maxWidth: 800, quality: 0.76 })
    await context.close()
  }

  // 10) notenstaender-groessenvergleich.webp — Vergleich Normal (100 %) vs Sehr groß (150 %) + Liedtext: Groß
  {
    const clip = { x: 24, y: 46, width: 720, height: 420 }
    const first = await openSeeded({ width: 768, height: 1024 }, {
      extraIdb: {
        'choir-stand-v1': {
          scale: 100, hintSeen: true, unrollVerses: false, fillEmptyRepeatLyrics: false,
          largeLyrics: false, allMeasureNumbers: false, showCounts: false, countGranularity: 'coarse',
        },
      },
    })
    await first.page.locator('.concert-launch').click()
    await first.page.waitForSelector('.stand-page svg', { timeout: 20000 })
    await first.page.waitForTimeout(450)
    const pngNormal = await first.page.screenshot({ type: 'png', clip })
    await first.context.close()

    const second = await openSeeded({ width: 768, height: 1024 }, {
      extraIdb: {
        'choir-stand-v1': {
          scale: 150, hintSeen: true, unrollVerses: false, fillEmptyRepeatLyrics: false,
          largeLyrics: true, allMeasureNumbers: false, showCounts: false, countGranularity: 'coarse',
        },
      },
    })
    await second.page.locator('.concert-launch').click()
    await second.page.waitForSelector('.stand-page svg', { timeout: 20000 })
    await second.page.waitForTimeout(450)
    const pngLarge = await second.page.screenshot({ type: 'png', clip })
    await saveComparisonWebp(second.page, pngNormal, pngLarge, 'notenstaender-groessenvergleich.webp', { maxWidth: 920, quality: 0.78 })
    await second.context.close()
  }

  // 11) partitur-ueben.webp — Reader mit Abend am Fluss (860x580)
  {
    const { context, page } = await openSeeded({ width: 860, height: 580 })
    await page.locator('nav button', { hasText: 'Bibliothek' }).click()
    await page.getByRole('button', { name: 'Übungen', exact: true }).click()
    await page.getByText('Abend am Fluss').first().click()
    await page.waitForSelector('.score-paper svg .vf-stavenote', { timeout: 15000 })
    await page.waitForTimeout(450)
    await saveWebp(page, 'partitur-ueben.webp', { maxWidth: 920, quality: 0.78 })
    await context.close()
  }

  // 12) zaehlhilfe-notenstaender.webp — Taktnummern + Zählzeiten + freie Mehrtaktpause (860x620)
  {
    const { context, page } = await openSeeded({ width: 860, height: 620 }, {
      extraIdb: {
        'choir-stand-v1': {
          scale: 130, hintSeen: true, unrollVerses: false, fillEmptyRepeatLyrics: false,
          largeLyrics: false, allMeasureNumbers: true, showCounts: true, countGranularity: 'all',
        },
      },
    })
    await page.locator('nav button', { hasText: 'Bibliothek' }).click()
    await page.getByText('Friedensgruß').first().click()
    await page.waitForSelector('.score-paper svg .vf-stavenote', { timeout: 15000 })
    await page.getByRole('button', { name: 'Mehr' }).click()
    await page.getByRole('button', { name: 'Notenständer' }).click()
    await page.waitForSelector('.stand-page svg', { timeout: 15000 })
    await page.waitForTimeout(450)
    await saveWebp(page, 'zaehlhilfe-notenstaender.webp', { maxWidth: 880, quality: 0.78 })
    await context.close()
  }

  // 13) reader-mixer-zaehlzeiten.webp — Reader Stimmen-Mixer mit Zählzeiten Grob/Alle + 6/8-Hinweis (430x820)
  {
    const { context, page } = await openSeeded({ width: 430, height: 820 }, {
      extraIdb: {
        'choir-reader-v1': {
          showLyrics: true, mode: 'listen', octave: 'adapt_to_voice', hint: 'off', countMode: 'quarter',
          zoom: 1, bpm: 80, target: 100, ramp: false, all: false, fade: false, beatVisible: true,
          click: true, subdivision: false, accompany: false, ribbon: true, live: false,
        },
      },
    })
    await page.locator('nav button', { hasText: 'Bibliothek' }).click()
    await page.getByText('Winterstern').first().click()
    await page.waitForSelector('.score-paper svg .vf-stavenote', { timeout: 15000 })
    await page.getByRole('button', { name: 'Stimmen-Mixer' }).click()
    await page.waitForSelector('[role="dialog"] select')
    await page.evaluate(() => {
      const lbl = [...document.querySelectorAll('[role="dialog"] label')].find(l => l.textContent?.includes('Zählzeiten'))
      lbl?.scrollIntoView({ block: 'center' })
    })
    await page.waitForTimeout(200)
    await saveWebp(page, 'reader-mixer-zaehlzeiten.webp', { maxWidth: 540, quality: 0.76 })
    await context.close()
  }

  // 14) bleistift-stempel.webp — Bleistift & Stempel direkt an einer Note (390x844)
  {
    const { context, page } = await openSeeded({ width: 390, height: 844 })
    await page.locator('nav button', { hasText: 'Bibliothek' }).click()
    await page.getByRole('button', { name: 'Übungen', exact: true }).click()
    await page.getByText('Abend am Fluss').first().click()
    await page.waitForSelector('.score-paper svg .vf-stavenote', { timeout: 15000 })
    await page.getByRole('button', { name: 'Mehr' }).click()
    await page.getByRole('button', { name: /Bleistift/ }).click()
    await page.waitForTimeout(250)
    const noteEl = page.locator('#osmd-m0-0 .vf-stavenote').first()
    const box = await noteEl.boundingBox()
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
    await page.waitForSelector('.note-mark-popover', { timeout: 8000 })
    await page.getByRole('button', { name: /höher/ }).click()
    await page.waitForTimeout(250)
    await saveWebp(page, 'bleistift-stempel.webp', { maxWidth: 560, quality: 0.78 })
    await context.close()
  }

  // 15) fokus-editor-volta.webp — Fokus-Editor mit einzelnem Rückgängig-Icon in .bar-head + 1. Haus (410x844)
  {
    const { context, page } = await openSeeded({ width: 410, height: 844 })
    await page.locator('nav button', { hasText: 'Bibliothek' }).click()
    await page.getByText('Morgenlied im Tal').first().click()
    await page.waitForSelector('.score-paper svg .vf-stavenote', { timeout: 15000 })
    await page.getByRole('button', { name: 'Mehr' }).click()
    await page.getByRole('button', { name: 'Bearbeiten' }).click()
    await page.waitForSelector('.editing-bar', { timeout: 8000 })
    await page.waitForTimeout(200)
    const targetBar = page.locator('#osmd-m4-0 .vf-stavenote').first()
    const box = await targetBar.boundingBox()
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
    await page.waitForSelector('.composer', { timeout: 8000 })
    await page.getByRole('button', { name: 'Vortrag', exact: true }).click()
    await page.waitForTimeout(250)
    await saveWebp(page, 'fokus-editor-volta.webp', { maxWidth: 560, quality: 0.78 })
    await context.close()
  }

  // 16) editor-taktbereich.webp — BarRangeSheet mit Vorschau & Warnhinweis (430x820)
  {
    const { context, page } = await openSeeded({ width: 430, height: 820 })
    await page.locator('nav button', { hasText: 'Bibliothek' }).click()
    await page.getByText('Morgenlied im Tal').first().click()
    await page.waitForSelector('.score-paper svg .vf-stavenote', { timeout: 15000 })
    await page.getByRole('button', { name: 'Mehr' }).click()
    await page.getByRole('button', { name: 'Bearbeiten' }).click()
    await page.waitForSelector('.editing-bar', { timeout: 8000 })
    await page.waitForTimeout(250)
    const firstNote = page.locator('#osmd-m4-0 .vf-stavenote').first()
    const box = await firstNote.boundingBox()
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
    await page.waitForSelector('.composer', { timeout: 8000 })
    await page.selectOption('.composer select[aria-label="Takt"]', 'range')
    await page.waitForSelector('[role="dialog"] .signature-clefs')
    await page.getByRole('button', { name: /überschreiben/ }).click()
    await page.waitForTimeout(200)
    await saveWebp(page, 'editor-taktbereich.webp', { maxWidth: 540, quality: 0.76 })
    await context.close()
  }

  await browser.close()
} finally {
  server.close()
}

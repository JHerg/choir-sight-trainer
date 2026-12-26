// Reproducible documentation screenshots for docs/bilder/*.webp.
// Run after `npm run build` inside frontend/: `npm run docs:shots`.
// Uses exclusively the built-in demo piece ("Abend am Fluss") and a neutral
// fictional dummy piece ("Morgenlied im Tal") — zero copyrighted material.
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

function makeDummyScoreXml() {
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

const dummyPiece = {
  id: 'sheet:doc-morgenlied',
  title: 'Morgenlied im Tal',
  xml: makeDummyScoreXml(),
  builtIn: false,
}

const sampleSetlist = {
  id: 'setlist:doc-probe',
  name: 'Chorprobe',
  updatedAt: '2026-12-26T10:00:00.000Z',
  items: [
    { id: 'doc-i1', pieceId: dummyPiece.id, verses: null },
    { id: 'doc-i2', pieceId: 'demo:abend', verses: null },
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
 * Capture a crisp WebP screenshot using Chromium's built-in libwebp encoder (0 extra dependencies).
 */
async function saveWebp(page, fileName, maxWidth, quality = 0.84) {
  const pngBuffer = await page.screenshot({ type: 'png' })
  const dataUrl = `data:image/png;base64,${pngBuffer.toString('base64')}`
  const webpBase64 = await page.evaluate(async ({ dataUrl, maxWidth, quality }) => {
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
    const encoded = canvas.toDataURL('image/webp', quality)
    return encoded.slice(encoded.indexOf(',') + 1)
  }, { dataUrl, maxWidth, quality })
  const outPath = join(outDir, fileName)
  const outBuf = Buffer.from(webpBase64, 'base64')
  writeFileSync(outPath, outBuf)
  console.log(`saved ${fileName} (${(outBuf.length / 1024).toFixed(1)} kB)`)
}

try {
  await new Promise(r => server.listen(0, '127.0.0.1', r))
  const { port } = server.address()
  const baseUrl = `http://127.0.0.1:${port}/`
  const browser = await chromium.launch({
    headless: true,
    ...(executablePath ? { executablePath } : {}),
  })

  async function openSeeded(viewport, extraIdb = {}) {
    const context = await browser.newContext({ viewport, deviceScaleFactor: 2 })
    const page = await context.newPage()
    await page.addInitScript(() => {
      localStorage.setItem('theme', 'light')
    })
    await page.goto(baseUrl, { waitUntil: 'networkidle' })
    await page.evaluate(async ({ piece, setlist, extraIdb }) => {
      localStorage.setItem('theme', 'light')
      await new Promise((res, rej) => {
        const req = indexedDB.open('keyval-store')
        req.onupgradeneeded = () => {
          if (!req.result.objectStoreNames.contains('keyval')) req.result.createObjectStore('keyval')
        }
        req.onsuccess = () => {
          const db = req.result
          const tx = db.transaction('keyval', 'readwrite')
          const st = tx.objectStore('keyval')
          st.put(piece, piece.id)
          st.put([setlist], 'choir-setlists-v1')
          st.put('light', 'choir-theme-v1')
          for (const [k, v] of Object.entries(extraIdb)) st.put(v, k)
          tx.oncomplete = () => { db.close(); res() }
          tx.onerror = () => rej(tx.error)
        }
        req.onerror = () => rej(req.error)
      })
    }, { piece: dummyPiece, setlist: sampleSetlist, extraIdb })
    await page.reload({ waitUntil: 'networkidle' })
    await page.waitForTimeout(300)
    return { context, page }
  }

  // 1) probenraum.webp — Home workbench (390x844)
  {
    const { context, page } = await openSeeded({ width: 390, height: 844 })
    await saveWebp(page, 'probenraum.webp', 640, 0.84)
    await context.close()
  }

  // 2) partitur-ueben.webp — Reader with "Abend am Fluss" (tablet landscape 860x580)
  {
    const { context, page } = await openSeeded({ width: 860, height: 580 })
    await page.getByRole('button', { name: 'Bibliothek', exact: true }).click()
    await page.waitForSelector('.library')
    await page.getByText('Abend am Fluss').first().click()
    await page.waitForSelector('.score-paper svg .vf-stavenote', { timeout: 15000 })
    await page.waitForTimeout(450)
    await saveWebp(page, 'partitur-ueben.webp', 1000, 0.84)
    await context.close()
  }

  // 3) bleistift-stempel.webp — Pencil & Stamps popover on "Abend am Fluss" (390x844)
  {
    const { context, page } = await openSeeded({ width: 390, height: 844 })
    await page.getByRole('button', { name: 'Bibliothek', exact: true }).click()
    await page.waitForSelector('.library')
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
    await saveWebp(page, 'bleistift-stempel.webp', 640, 0.84)
    await context.close()
  }

  // 4) notenstaender.webp — MusicStand with HUD open on "Morgenlied im Tal" in Setlist (820x600)
  {
    const { context, page } = await openSeeded(
      { width: 820, height: 600 },
      { 'choir-stand-v1': { scale: 100, hintSeen: true, unrollVerses: false } },
    )
    await page.getByRole('button', { name: 'Bibliothek', exact: true }).click()
    await page.waitForSelector('.library')
    await page.getByRole('button', { name: 'Mappen', exact: true }).click()
    await page.getByText('Chorprobe').first().click()
    await page.waitForTimeout(200)
    await page.getByText('Morgenlied im Tal').first().click()
    await page.waitForSelector('.score-paper svg .vf-stavenote', { timeout: 15000 })
    await page.getByRole('button', { name: 'Mehr' }).click()
    await page.getByRole('button', { name: 'Notenständer' }).click()
    await page.waitForSelector('.stand-page svg', { timeout: 15000 })
    await page.waitForTimeout(450)
    const box = await page.locator('.stand-surface').boundingBox()
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
    await page.waitForSelector('.stand-verse-btn', { timeout: 5000 })
    await page.waitForTimeout(250)
    await saveWebp(page, 'notenstaender.webp', 960, 0.84)
    await context.close()
  }

  // 5) fokus-editor-volta.webp — BarEditor Vortrag with 1. Haus bracket on "Morgenlied im Tal" (390x844)
  {
    const { context, page } = await openSeeded({ width: 390, height: 844 })
    await page.getByRole('button', { name: 'Bibliothek', exact: true }).click()
    await page.waitForSelector('.library')
    await page.getByText('Morgenlied im Tal').first().click()
    await page.waitForSelector('.score-paper svg .vf-stavenote', { timeout: 15000 })
    await page.getByRole('button', { name: 'Mehr' }).click()
    await page.getByRole('button', { name: 'Bearbeiten' }).click()
    await page.waitForSelector('.editing-bar', { timeout: 8000 })
    await page.waitForTimeout(200)
    const m5 = page.locator('#osmd-m4-0 .vf-stavenote').first()
    await m5.scrollIntoViewIfNeeded()
    const box = await m5.boundingBox()
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
    await page.waitForSelector('.composer', { timeout: 8000 })
    await page.getByRole('button', { name: 'Vortrag', exact: true }).click()
    await page.waitForTimeout(250)
    await saveWebp(page, 'fokus-editor-volta.webp', 640, 0.84)
    await context.close()
  }

  await browser.close()
} finally {
  server.close()
}

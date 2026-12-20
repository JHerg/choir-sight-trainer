import { fullPage, perspective, type Corners, type Point } from '../core/scan'

export const maxPages = 12
const maxPageEdge = 2400
export interface ScanPage {
  source: Blob
  image: Blob
  preview: Blob
  corners: Corners
  contrast: boolean
  turn: number
  width: number
  height: number
}

function canvas(width:number, height:number) {
  const node = document.createElement('canvas')
  node.width = width
  node.height = height
  const context = node.getContext('2d')
  if (!context) throw Error('Zu wenig Speicher. Bitte weniger Seiten wählen.')
  context.imageSmoothingQuality = 'high'
  context.fillStyle = 'white'
  context.fillRect(0,0,width,height)
  return context
}

async function encode(node:HTMLCanvasElement, type="image/jpeg") {
  try {
    return await new Promise<Blob>((resolve,reject) => node.toBlob(
      data => data ? resolve(data) : reject(Error('Bild konnte nicht vorbereitet werden.')), type, .95))
  } finally { node.width = node.height = 0 }
}

export async function renderPage(source:Blob, corners=fullPage, turn=0, contrast=true):Promise<ScanPage> {
  const map = perspective(corners)
  const bitmap = await createImageBitmap(source,{imageOrientation:'from-image'})
  const scale = Math.min(1,maxPageEdge/Math.max(bitmap.width,bitmap.height))
  const width = Math.round(bitmap.width*scale), height = Math.round(bitmap.height*scale)
  const input = canvas(width,height)
  input.drawImage(bitmap,0,0,width,height)
  bitmap.close()
  const pixels = input.getImageData(0,0,width,height).data
  input.canvas.width = input.canvas.height = 0
  const edge = ([x,y]: Point,[u,v]:Point) => Math.hypot((x-u)*width,(y-v)*height)
  const [a,b,c,d] = corners
  const w = Math.round(Math.max(edge(a,b),edge(c,d)))
  const h = Math.round(Math.max(edge(a,d),edge(b,c)))
  if (Math.min(w,h)<32) throw Error('Der Ausschnitt ist zu klein.')
  const output = canvas(turn%2?h:w,turn%2?w:h)
  const result = output.createImageData(output.canvas.width, output.canvas.height)
  // Bilinear sampling preserves fine staff lines across subpixel shifts.
  for (let j=0; j<h; j++) for (let i=0; i<w; i++) {
    const [u,v] = map(i/(w-1),j/(h-1))
    const x = Math.max(0,Math.min(width-1,u*(width-1)))
    const y = Math.max(0,Math.min(height-1,v*(height-1)))
    const left = Math.min(width-2,Math.floor(x)), top = Math.min(height-2,Math.floor(y))
    const dx = x-left, dy = y-top, k = top*width+left
    const target = turn===1 ? i*h+h-1-j : turn===2 ? w*h-1-(j*w+i) : turn===3 ? (w-1-i)*h+j : j*w+i
    const p = target*4
    // The service needs the original hue before it boosts contrast or binarizes.
    for (let channel=0;channel<3;channel++) {
      const q = k*4+channel, below = q+width*4
      result.data[p+channel] = (pixels[q]!*(1-dx)+pixels[q+4]!*dx)*(1-dy)
        + (pixels[below]!*(1-dx)+pixels[below+4]!*dx)*dy
    }
    result.data[p+3] = 255
  }
  output.putImageData(result,0,0)
  // Keep the gallery small enough to display a full stack on mobile Safari.
  const ratio = Math.min(1,320/Math.max(w,h))
  const thumb = canvas(Math.round(output.canvas.width*ratio),Math.round(output.canvas.height*ratio))
  // Show the actual colour upload. Contrast is applied once in the service.
  thumb.drawImage(output.canvas,0,0,thumb.canvas.width,thumb.canvas.height)
  const preview = await encode(thumb.canvas)
  const type = w*h<=1_400_000 ? 'image/png' : 'image/jpeg'
  return {source, image:await encode(output.canvas,type), preview, width,height,corners,turn,contrast}
}

export async function preparePages(files:File[], limit:number) {
  const pages:ScanPage[] = []
  function check(total:number) {
    if (total>limit) throw Error('Bitte höchstens zwölf Seiten zusammen scannen.')
  }
  check(files.length)
  for (const file of files) {
    if (file.type !== 'application/pdf' && !/\.pdf$/i.test(file.name)) {
      check(pages.length+1)
      pages.push(await renderPage(file))
      continue
    }
    const pdf = await import('pdfjs-dist')
    pdf.GlobalWorkerOptions.workerSrc = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default
    const task = pdf.getDocument({data: new Uint8Array(await file.arrayBuffer())})
    try {
      const doc = await task.promise
      check(pages.length+doc.numPages)
      for (let i=1;i<=doc.numPages;i++) {
        const page = await doc.getPage(i)
        const {width,height} = page.getViewport({scale:1})
        const viewport = page.getViewport({scale:maxPageEdge/Math.max(width,height)})
        const target = canvas(Math.ceil(viewport.width),Math.ceil(viewport.height))
        await page.render({canvas:target.canvas,viewport}).promise
        page.cleanup()
        pages.push(await renderPage(await encode(target.canvas)))
      }
    } finally { await task.destroy() }
  }
  return pages
}

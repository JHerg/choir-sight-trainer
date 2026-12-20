import { afterEach, expect, it, vi } from 'vitest'
import { renderPage } from '../src/ui/scanImages'
import { fullPage } from '../src/core/scan'

afterEach(()=>{
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

it('erhält Farbe und Auflösung beim Upload und ändert nur den Auftrag für die Kontrastverstärkung',async()=>{
  const width=400, height=500
  const pixels=new Uint8ClampedArray(width*height*4)
  pixels.set([230,160,50,255,42,30,19,255])
  const source=new Blob()
  vi.stubGlobal('createImageBitmap',vi.fn(async()=>({width,height,close:vi.fn()})))
  const draws:{size:number[],filter:string}[]=[]
  const uploads:Uint8ClampedArray[]=[]
  const create=document.createElement.bind(document)
  vi.spyOn(document,'createElement').mockImplementation((tag:string)=>{
    const canvas=create('canvas')
    if (tag!=='canvas') return create(tag)
    const context={
      canvas,filter:'none',fillRect:vi.fn(),
      drawImage:()=>draws.push({size:[canvas.width,canvas.height],filter:context.filter}),
      getImageData:()=>({data:pixels}),
      createImageData:()=>({data:new Uint8ClampedArray(pixels.length)}),
      putImageData:({data}:{data:Uint8ClampedArray})=>uploads.push(data),
    }
    Object.assign(canvas,{getContext:()=>context,
      toBlob:(done:BlobCallback,type:string)=>done(new Blob(['encoded'],{type}))})
    return canvas
  })
  for (const contrast of [true,false]) {
    const page=await renderPage(source,fullPage,0,contrast)
    expect(page.contrast).toBe(contrast)
    expect(page.image.type).toBe('image/png')
    expect(page.width).toBe(width)
    expect(page.height).toBe(height)
    expect(draws.at(-1)).toEqual({size:[256,320],filter:'none'})
    expect(uploads.at(-1)!.slice(0,8)).toEqual(pixels.slice(0,8))
  }
  expect(uploads[0]!.every((v,i)=>v===uploads[1]![i])).toBe(true)
})

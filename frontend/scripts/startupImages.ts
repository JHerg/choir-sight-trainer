import { readFileSync } from 'node:fs'
import { Resvg } from '@resvg/resvg-js'
import type { HtmlTagDescriptor, Plugin } from 'vite'

// iOS matches startup images by logical screen size, pixel ratio and orientation.
const screens = [
  [320,568,2], [375,667,2], [414,736,3], [375,812,3], [390,844,3],
  [393,852,3], [402,874,3], [414,896,2], [414,896,3], [428,926,3],
  [430,932,3], [440,956,3],
] as const

export function startupImages(base: string): Plugin {
  const links: HtmlTagDescriptor[] = []
  return {
    name: 'chorraum-startup-images',
    apply: 'build',
    buildStart() {
      links.length = 0
      const icon = readFileSync('public/icons/chorraum.svg', 'utf8')
      const emit = (fileName:string, width:number, height:number, size:number, background:string) => {
        const image = new Resvg(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
          <rect width="100%" height="100%" fill="${background}"/>
          ${icon.replace('<svg ', `<svg width="${size}" height="${size}" x="${(width-size)/2}" y="${(height-size)/2}" `)}
        </svg>`)
        this.emitFile({ type:'asset', fileName, source:image.render().asPng() })
      }
      emit('icons/apple-touch.png',180,180,180,'#1E3A5F')
      emit('icons/maskable.png',512,512,448,'#1E3A5F')
      links.push({tag:'link',attrs:{rel:'apple-touch-icon',sizes:'180x180',href:base+'icons/apple-touch.png'}})
      for (const [w,h,dpr] of screens) {
        for (const landscape of [false,true]) {
          const width = (landscape ? h : w)*dpr
          const height = (landscape ? w : h)*dpr
          for (const scheme of ['light','dark']) {
            const path = `startup/${width}x${height}-${scheme}.png`
            emit(path,width,height,88*dpr,scheme==='light'?'#FAF8F4':'#141619')
            const media = [
              `(device-width: ${w}px)`, `(device-height: ${h}px)`, `(-webkit-device-pixel-ratio: ${dpr})`,
              `(orientation: ${landscape?'landscape':'portrait'})`, `(prefers-color-scheme: ${scheme})`,
            ].join(' and ')
            links.push({tag:'link',attrs:{rel:'apple-touch-startup-image',media,href:base+path}})
          }
        }
      }
    },
    transformIndexHtml() { return links.map(link=>({...link,injectTo:'head' as const})) },
  }
}

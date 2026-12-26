import { lstatSync, readdirSync } from 'node:fs'
import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import mkcert from 'vite-plugin-mkcert'
import { VitePWA } from 'vite-plugin-pwa'
import { startupImages } from './scripts/startupImages'

const pages = '/choir-sight-trainer/'

// Vite copies everything under public/, even files excluded from Git.
function checkPublicFiles() {
  const allowed = [
    /^icons\/chorraum(?:-(?:192|512)\.png|\.svg)$/,
    /^exercises\/[1-6]-[CFG]\.mxl$/,
    /^sounds\/cello\/(?:36|40|47|50|53|57)\.mp3$/,
    /^sounds\/piano\/Mp (?:G1|[CEG][23]|[BCEG]4)\.m4a$/,
  ]
  for (const file of readdirSync('public', {recursive:true, encoding:'utf8'})) {
    const stat = lstatSync('public/' + file)
    if (stat.isDirectory()) continue
    if (!stat.isFile() || !allowed.some(pattern => pattern.test(file.replaceAll('\\', '/')))) {
      throw new Error('Nicht für die Veröffentlichung freigegeben: public/' + file)
    }
  }
}

export default defineConfig(({ command, mode, isPreview }) => ({
  base: command === 'build' || isPreview ? pages : '/',
  // The worklet is loaded on demand. Prebundle its dependency before the first mic gesture.
  optimizeDeps: { include: ['pitchy', 'opensheetmusicdisplay'] },
  server: {
    fs: { allow: ['.', '../docs'] },
    proxy: { '/api/omr/scan': { target:'http://127.0.0.1:8000', rewrite:()=>'/scan' } },
  },
  preview: { proxy: {} },
  plugins: [
    react(),
    tailwindcss(),
    { name:'check-public-files', apply:'build', buildStart:checkPublicFiles },
    startupImages(pages),
    command === 'serve' && mode !== 'test' && mkcert(),
    VitePWA({
      disable: command === 'serve',
      scope: pages,
      workbox: {
        globPatterns:['**/*.{js,mjs,css,html,ico,png,svg,webp,woff2,m4a,mp3,mxl}'],
        navigateFallback: pages + 'index.html',
      },
      registerType: 'prompt',
      includeManifestIcons: false,
      manifest: {
        name: 'Chorraum – Vom-Blatt-Singen',
        short_name: 'Chorraum',
        lang: 'de',
        id: pages,
        start_url: pages,
        scope: pages,
        display: 'standalone',
        background_color: '#FAF8F4',
        theme_color: '#FAF8F4',
        icons: [
          {src:pages+'icons/chorraum-192.png',type:'image/png',sizes:'192x192',purpose:'any'},
          {src:pages+'icons/chorraum-512.png',type:'image/png',sizes:'512x512',purpose:'any'},
          {src:pages+'icons/maskable.png',type:'image/png',sizes:'512x512',purpose:'maskable'},
        ],
      },
    }),
  ],
  test: { environment: 'jsdom', setupFiles: './tests/setup.ts' },
}))

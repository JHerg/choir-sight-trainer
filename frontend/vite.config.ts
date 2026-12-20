import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import mkcert from 'vite-plugin-mkcert'
import { VitePWA } from 'vite-plugin-pwa'
import { startupImages } from './scripts/startupImages'

export default defineConfig(({ command, mode }) => ({
  // The worklet is loaded on demand. Prebundle its dependency before the first mic gesture.
  optimizeDeps: { include: ['pitchy', 'opensheetmusicdisplay'] },
  server: {
    proxy: { '/api/omr/scan': { target:'http://127.0.0.1:8000', rewrite:()=>'/scan' } },
  },
  plugins: [
    react(),
    tailwindcss(),
    startupImages(),
    command === 'serve' && mode !== 'test' && mkcert(),
    VitePWA({
      workbox: { globPatterns:['**/*.{js,mjs,css,html,ico,png,svg,woff2}'] },
      registerType: 'autoUpdate',
      includeAssets: ['icons/chorraum.svg', 'sounds/**/*.{m4a,mp3}', 'exercises/*.mxl'],
      manifest: {
        name: 'Chorraum – Vom-Blatt-Singen',
        short_name: 'Chorraum',
        lang: 'de',
        start_url: '/',
        display: 'standalone',
        background_color: '#FAF8F4',
        theme_color: '#FAF8F4',
        icons: [
          {src:'/icons/chorraum-192.png',type:'image/png',sizes:'192x192',purpose:'any'},
          {src:'/icons/chorraum-512.png',type:'image/png',sizes:'512x512',purpose:'any'},
          {src:'/icons/maskable.png',type:'image/png',sizes:'512x512',purpose:'maskable'},
        ],
      },
    }),
  ],
  test: { environment: 'jsdom', setupFiles: './tests/setup.ts' },
}))

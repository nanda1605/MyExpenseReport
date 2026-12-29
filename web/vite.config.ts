import { fileURLToPath, URL } from 'node:url'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'
import { manifest } from './src/pwa/manifest.ts'

// GitHub Pages serves a project under /<repo>/; the deploy workflow sets VITE_BASE to that.
const base = process.env.VITE_BASE ?? '/'

// https://vite.dev/config/
export default defineConfig({
  base,
  // jsPDF's optional libraries: unused here, and they would be downloaded and kept on every phone.
  resolve: {
    alias: [{ find: /^(html2canvas|canvg|dompurify)$/, replacement: fileURLToPath(new URL('./src/pwa/unused.ts', import.meta.url)) }],
  },
  plugins: [
    react(),
    VitePWA({
      // A new version waits until every window of the app has closed, so it never arrives mid-entry.
      registerType: 'prompt',
      manifest: manifest(base),
      // Everything is precached, so that screens loaded on demand also work offline.
      workbox: { globPatterns: ['**/*.{js,mjs,css,html,svg,png}'] },
    }),
  ],
})

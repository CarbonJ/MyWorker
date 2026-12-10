import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'
import path from 'path'
import pkg from './package.json'

// https://vite.dev/config/
export default defineConfig({
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
  },
  plugins: [
    // Tighten the CSP for production builds: drop 'unsafe-inline' from
    // script-src and the dev server's websocket from connect-src. Both stay in
    // index.html for dev (@vitejs/plugin-react injects an inline react-refresh
    // preamble; hot reload uses the websocket); the built app needs neither
    // (theme bootstrap is /theme-init.js).
    {
      name: 'csp-tighten-prod',
      apply: 'build' as const,
      transformIndexHtml(html: string) {
        // Also drop the dev server's websocket from connect-src. Fails the build
        // if index.html changes so either rule no longer matches.
        const rules: [string, string][] = [
          ["script-src 'self' 'wasm-unsafe-eval' 'unsafe-inline'", "script-src 'self' 'wasm-unsafe-eval'"],
          ["connect-src 'self' ws://localhost:5173", "connect-src 'self'"],
        ]
        for (const [from, to] of rules) {
          if (!html.includes(from)) throw new Error(`csp-tighten-prod: "${from}" not found in index.html`)
          html = html.replace(from, to)
        }
        return html
      },
    },
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      strategies: 'generateSW',
      workbox: {
        skipWaiting: true,
        clientsClaim: true,
        // The SQLite engine's .wasm is precached too, so the first start after an
        // update (including the one-time engine migration) works offline
        globPatterns: ['**/*.{js,css,html,ico,png,svg,wasm}'],
        // The app is one bundle and must be precached to work offline; it passed the 2 MiB default
        maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
        // Serves the manifest with the display name from Settings, so an
        // installed app is renamed too (public/app-name-sw.js)
        importScripts: ['app-name-sw.js'],
      },
      manifest: {
        name: 'MyWorker',
        short_name: 'MyWorker',
        description: 'Project and task management for Risk Managers',
        theme_color: '#ffffff',
        background_color: '#ffffff',
        display: 'standalone',
        icons: [
          {
            src: 'pwa-192x192.png',
            sizes: '192x192',
            type: 'image/png',
          },
          {
            src: 'pwa-512x512.png',
            sizes: '512x512',
            type: 'image/png',
          },
          {
            src: 'pwa-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
    }),
  ],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  // Suppress the "new URL(...) doesn't exist at build time" warning from the
  // vendored wa-sqlite-async.mjs Emscripten glue. At runtime, our locateFile
  // hook intercepts the WASM path so this branch is never reached.
  build: {
    rollupOptions: {
      onwarn(warning, warn) {
        if (warning.code === 'INVALID_ANNOTATION' ||
            (warning.message?.includes('wa-sqlite-async.wasm') && warning.message?.includes("doesn't exist"))) {
          return
        }
        warn(warning)
      },
    },
  },
})

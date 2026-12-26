import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// The publik app token is public by design: it only makes keys for this app.
const token = process.env.PUBLIK_APP_TOKEN ?? (existsSync('publik-app-token.txt') ? readFileSync('publik-app-token.txt', 'utf8') : '')

// web/lang makes every element, so that its texts are in the language of the user.
export default defineConfig({ root: 'web', plugins: [react({ jsxImportSource: '@lang' })], resolve: { alias: { '@lang': fileURLToPath(new URL('web/lang', import.meta.url)) } }, define: { __PUBLIK_APP_TOKEN__: JSON.stringify(token.trim()) }, build: { outDir: '../dist', emptyOutDir: true } })

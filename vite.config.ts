import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { readFile, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'

export default defineConfig({
  plugins: [
    vue(),
    {
      name: 'version-offline-shell',
      apply: 'build',
      async closeBundle() {
        const page = await readFile('dist/index.html')
        const script = await readFile('public/sw.js', 'utf8')
        const hash = createHash('sha256').update(page).update(script).digest('hex').slice(0, 16)
        await writeFile('dist/sw.js', script.replace(/foldmark-shell-v\d+/, 'foldmark-shell-' + hash))
      },
    },
  ],
  build: {
    target: 'es2022',
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('/node_modules/')) return
          if (id.includes('prosemirror-')) return 'prosemirror'
          if (/\/(?:lib0|yjs|y-protocols)\//.test(id)) return 'sync'
          if (/\/(?:@vue|vue)\//.test(id)) return 'vue'
          if (id.includes('/@tiptap/')) return 'editor'
        },
      },
    },
  },
  server: {
    host: '127.0.0.1',
    fs: {
      deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/.local/**', '**/.dev.vars*', '**/*.log'],
    },
  },
})

import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'

const here = path => fileURLToPath(new URL(path, import.meta.url))

export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: [
      { find: '@/lib/custom-chat-transport', replacement: here('./src/custom-chat-transport.ts') },
      { find: '@jan-assets', replacement: here('./.jan-upstream/assets') },
      { find: '@', replacement: here('./.jan-upstream') },
    ],
  },
  build: {
    target: 'chrome120',
    reportCompressedSize: false,
  },
})

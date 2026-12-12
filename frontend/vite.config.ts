import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    // Send every /api request to the Go backend, so the browser sees one website and keeps the login cookie.
    proxy: {
      '/api': 'http://localhost:8080',
    },
  },
})
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// The shared axios instance uses baseURL http://localhost:5173 (the Vite origin), so /api
// must be proxied to the Express server. Override the target with API_ORIGIN if needed.
export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      '/api': {
        target: process.env.API_ORIGIN || 'http://localhost:3000',
        changeOrigin: true,
      },
    },
  },
})

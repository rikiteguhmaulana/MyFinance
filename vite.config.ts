import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'
import path from 'path'

const basePath = process.env.VITE_BASE_PATH || '/'

// https://vite.dev/config/
export default defineConfig({
  base: basePath,
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      devOptions: {
        enabled: true,
      },
      includeAssets: ['favicon.ico', 'icons/logo.jpg', 'icons/*.png', 'icons/*.svg'],
      manifest: {
        name: 'MyFinance — Personal Finance Management',
        short_name: 'MyFinance',
        description: 'Aplikasi Personal Finance Management aman, akurat, dan terstruktur',
        theme_color: '#0f172a',
        background_color: '#ffffff',
        display: 'standalone',
        orientation: 'portrait-primary',
        start_url: basePath,
        scope: basePath,
        icons: [
          {
            src: `${basePath}icons/logo.jpg`,
            sizes: '192x192',
            type: 'image/jpeg',
          },
          {
            src: `${basePath}icons/logo.jpg`,
            sizes: '512x512',
            type: 'image/jpeg',
          },
          {
            src: `${basePath}icons/logo.jpg`,
            sizes: '512x512',
            type: 'image/jpeg',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,ico,png,svg,jpg,jpeg,woff2}'],
        navigateFallback: `${basePath}index.html`,
        // NFR-13 & NFR-14: Never cache private financial API calls
        runtimeCaching: [
          {
            urlPattern: /^https:\/\/.*\.supabase\.co\/.*/i,
            handler: 'NetworkOnly',
            options: {
              backgroundSync: {
                name: 'supabase-no-cache',
                options: {
                  maxRetentionTime: 1,
                },
              },
            },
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
})

import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import {defineConfig} from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import { handleLocalStoreApiRequest, ensureStorageDirectories } from './server';

export default defineConfig(() => {
  const currentBuildTime = Date.now();
  ensureStorageDirectories();
  return {
    define: {
      __APP_BUILD_TIME__: JSON.stringify(currentBuildTime),
    },
    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: [],
        manifest: {
          name: 'توريدة | Tawrida Restaurant Supply',
          short_name: 'توريدة',
          description: 'توريد جملة سريع لمستلزمات المطاعم والمقاهي والخضار الطازجة',
          lang: 'ar',
          dir: 'rtl',
          start_url: '/',
          scope: '/',
          display: 'standalone',
          orientation: 'portrait-primary',
          theme_color: '#0F2942',
          background_color: '#F8FAFC',
          icons: [
            {
              src: '/pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-maskable-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        workbox: {
          skipWaiting: true,
          clientsClaim: true,
          cleanupOutdatedCaches: true,
          globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2}'],
          navigateFallback: '/index.html',
          navigateFallbackDenylist: [/^\/api\//],
          runtimeCaching: [
            {
              urlPattern: /^https:\/\/(firestore|identitytoolkit|securetoken)\.googleapis\.com\/.*/i,
              handler: 'NetworkOnly',
            },
            {
              urlPattern: /\/api\/tawrida\/.*/i,
              handler: 'NetworkOnly',
            },
            {
              urlPattern: /\/images\/catalog\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'tawrida-catalog-images',
                expiration: { maxEntries: 120, maxAgeSeconds: 60 * 60 * 24 * 30 },
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'google-fonts-stylesheets',
                expiration: { maxEntries: 10, maxAgeSeconds: 60 * 60 * 24 * 365 },
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'google-fonts-webfonts',
                expiration: { maxEntries: 30, maxAgeSeconds: 60 * 60 * 24 * 365 },
              },
            },
          ],
        },
        devOptions: {
          enabled: true,
        },
      }),
      {
        name: 'local-server-storage-engine',
        configureServer(server) {
          server.middlewares.use(async (req, res, next) => {
            try {
              const handled = await handleLocalStoreApiRequest(req, res);
              if (!handled) {
                next();
              }
            } catch (err) {
              console.error('Local server storage middleware error:', err);
              next();
            }
          });
        },
        configurePreviewServer(server) {
          server.middlewares.use(async (req, res, next) => {
            try {
              const handled = await handleLocalStoreApiRequest(req, res);
              if (!handled) {
                next();
              }
            } catch (err) {
              console.error('Local preview storage middleware error:', err);
              next();
            }
          });
        },
      },
      {
        name: 'generate-version-json',
        generateBundle() {
          this.emitFile({
            type: 'asset',
            fileName: 'version.json',
            source: JSON.stringify({
              buildTime: currentBuildTime,
              buildDate: new Date(currentBuildTime).toISOString(),
            }),
          });
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(import.meta.dirname || process.cwd(), '.'),
      },
    },
    build: {
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (id.includes('node_modules/react') || id.includes('node_modules/react-dom')) {
              return 'react-vendor';
            }
            if (id.includes('node_modules/firebase/auth') || id.includes('node_modules/@firebase/auth')) {
              return 'firebase-auth';
            }
            if (id.includes('node_modules/firebase') || id.includes('node_modules/@firebase')) {
              return 'firebase-firestore';
            }
            if (id.includes('node_modules/lucide-react')) {
              return 'icons';
            }
            if (id.includes('src/components/tawrida/admin/')) {
              return 'tawrida-admin';
            }
          },
        },
      },
    },
    server: {
      host: '0.0.0.0',
      port: 3000,
      allowedHosts: true,
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Ignore /data and /public/uploads so local server JSON writes and image uploads never trigger Vite full-page reloads!
      watch:
        process.env.DISABLE_HMR === 'true'
          ? null
          : {
              ignored: [
                '**/data/**',
                '**/public/uploads/**',
                '**/android/**',
                '**/ios/**',
                '**/*.bak',
                '**/*.tmp',
              ],
            },
    },
  };
});

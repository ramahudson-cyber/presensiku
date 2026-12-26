import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: "autoUpdate",
      // Registrasi manual di main.jsx (butuh updateViaCache: "none").
      injectRegister: null,
      // svg/png/ico/woff2 sudah tercakup globPatterns — jangan diulang di sini
      // supaya tidak dobel di precache manifest.
      includeAssets: ["manifest.json"],
      manifest: {
        name: "e-Hadir",
        short_name: "e-Hadir",
        description: "Aplikasi Presensi Pegawai",
        start_url: "/",
        display: "standalone",
        background_color: "#ffffff",
        theme_color: "#ffffff",
        orientation: "portrait",
        icons: [
          {
            src: "/icon-192.png",
            sizes: "192x192",
            type: "image/png",
            purpose: "any",
          },
          {
            src: "/icon-512.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "any",
          },
          {
            src: "/icon-512.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "maskable",
          },
          {
            src: "/favicon.svg",
            sizes: "any",
            type: "image/svg+xml",
            purpose: "any",
          },
        ],
      },
      workbox: {
        // Hanya index.html yang diprecache sebagai dokumen — file HTML lain di public/ tidak.
        globPatterns: ["index.html", "**/*.{ico,png,svg,woff2}"],
        navigateFallbackDenylist: [
          /^\/assets\//,
          /^\/api\//,
          /^\/version\.json$/,
          /^\/sw\.js$/,
          /^\/registerSW\.js$/,
        ],
        runtimeCaching: [
          // Model wajah face-api.js (~7 MB): CacheFirst — diunduh sekali lalu
          // dipakai dari cache. Tanpa ini, PWA mengunduh ulang model setiap
          // kali sheet verifikasi dibuka (terasa lama di iPhone lama + LTE),
          // karena file model bukan script/style/document sehingga tidak
          // tercakup aturan di bawah. Model terikat face-api.js 0.22.2;
          // bila model diganti, naikkan versi cacheName ini.
          {
            urlPattern: ({ url }) => url.pathname.startsWith("/models/"),
            handler: "CacheFirst",
            options: {
              cacheName: "face-models-cache-v1",
              cacheableResponse: { statuses: [200] },
              expiration: { maxEntries: 20, maxAgeSeconds: 60 * 60 * 24 * 30, purgeOnQuotaError: true },
            },
          },
          // JS/CSS: NetworkFirst, tapi JANGAN pernah cache respons HTML (bisa terjadi
          // saat SPA-fallback menelan 404 aset lama) — MIME text/html bikin module gagal
          // dieksekusi = white screen permanen.
          {
            urlPattern: ({ request }) => request.destination === "script" || request.destination === "style",
            handler: "NetworkFirst",
            options: {
              cacheName: "js-css-runtime-cache",
              networkTimeoutSeconds: 10,
              cacheableResponse: { statuses: [200] },
              expiration: { maxEntries: 60, maxAgeSeconds: 60 * 60 * 24 * 14, purgeOnQuotaError: true },
            },
          },
          // HTML: NetworkFirst
          {
            urlPattern: ({ request }) => request.destination === "document",
            handler: "NetworkFirst",
            options: {
              networkTimeoutSeconds: 5,
            },
          },
        ],
        clientsClaim: true,
        skipWaiting: true,
      },
    }),
  ],
  build: {
    // minSdk 24 (Android 7+). Tanpa target ini Vite mengeluarkan sintaks
    // modern (?. dan ??) yang membuat WebView Android 7-9 gagal total dengan
    // "SyntaxError: Unexpected token ?" — aplikasi putih kosong.
    target: ["es2019", "chrome70", "safari13"],
    rollupOptions: {
      output: {
        entryFileNames: "assets/[name].[hash].js",
        chunkFileNames: "assets/[name].[hash].js",
        assetFileNames: "assets/[name].[hash].[ext]",
      },
    },
  },
});
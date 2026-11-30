/**
 * BOH Lite 独立站点构建配置
 *
 * 为什么单独一份：Lite 是一个只读为主的极简站点（英雄 / 活动 / 抽奖），
 * 它复用主站的真源（auth store、activities/lottery/homeHeroes 数据层），
 * 但不加载主站的导航、论坛、商城、博莱克与 PWA。
 *
 * 用法：
 *   npm run dev:lite     本地调试（5174）
 *   npm run build:lite   产出 lite/dist（部署用）
 */
import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import { resolve } from 'path';
import { APUS_BRAND, renderApusHtml } from './lite/brand.config.js';

export default defineConfig({
  root: resolve(__dirname, 'lite'),
  // .env 在仓库根目录：Lite 必须与主站共用同一套 Supabase 凭据
  envDir: __dirname,
  base: './',
  plugins: [
    vue({
      template: {
        compilerOptions: {
          isCustomElement: (tag) => tag === 'altcha-widget',
        },
      },
    }),
    {
      name: 'apus-brand-assets',
      transformIndexHtml: {
        order: 'pre',
        handler(html) {
          return renderApusHtml(html);
        },
      },
      generateBundle() {
        this.emitFile({
          type: 'asset',
          fileName: 'manifest.webmanifest',
          source: JSON.stringify({
            name: APUS_BRAND.productName,
            short_name: APUS_BRAND.shortName,
            description: APUS_BRAND.description,
            start_url: './',
            scope: './',
            display: 'standalone',
            background_color: APUS_BRAND.themeColorLight,
            theme_color: APUS_BRAND.themeColorLight,
            icons: [
              {
                src: './assets/images/icon-192.png',
                sizes: '192x192',
                type: 'image/png',
                purpose: 'any',
              },
              {
                src: './assets/images/icon-512.png',
                sizes: '512x512',
                type: 'image/png',
                purpose: 'any',
              },
            ],
          }),
        });
      },
    },
  ],
  resolve: {
    alias: [
      // 必须先于 '@' 匹配：把主站 router 换成只会外跳的替身
      {
        find: /^@\/router$/,
        replacement: resolve(__dirname, 'lite/src/stubs/main-router.js'),
      },
      {
        find: /^@\/data\/skinLibrary\.js$/,
        replacement: resolve(__dirname, 'lite/src/stubs/skin-library.js'),
      },
      { find: '@', replacement: resolve(__dirname, 'src') },
      { find: '@lite', replacement: resolve(__dirname, 'lite/src') },
    ],
  },
  build: {
    outDir: resolve(__dirname, 'lite/dist'),
    emptyOutDir: true,
    target: 'es2022',
    cssCodeSplit: true,
    assetsInlineLimit: 4096,
    chunkSizeWarningLimit: 700,
    // 部署到 Trae 站点走 StaticWeb：文件数必须可控，刻意不做大块拆分
    rollupOptions: {
      output: {
        manualChunks: {
          vue: ['vue', 'pinia', 'pinia-plugin-persistedstate'],
          supabase: ['@supabase/supabase-js'],
        },
      },
    },
  },
  server: {
    port: 5174,
    strictPort: true,
    open: false,
  },
  preview: {
    port: 4174,
  },
});

import { defineConfig } from 'astro/config';
import vue from '@astrojs/vue';
import tailwindcss from '@tailwindcss/vite';
import { fileURLToPath } from 'node:url';
import { ourPalette } from './theme/palette.mjs';

// 【本站改动】朋友原版固定 base '/note'、随他的 Cloudflare Pages 发布。
// 本站由 scripts/build-train.mjs 构建：base 默认 '/train'（GitHub Pages 为 '/BusinessWeb/train'），
// 输出直接写进主站 dist/train，与主站同域部署。
const site = process.env.SITE_URL || 'https://business-web-black.vercel.app';
const base = process.env.TRAIN_BASE || '/train';
const outDir = process.env.TRAIN_OUT_DIR || './dist';
// 【本站改动】构建时把朋友源码里写死的 Tailwind 色值换成主站色板（theme/palette.mjs）。
const trainRoot = fileURLToPath(new URL('..', import.meta.url));

export default defineConfig({
  integrations: [vue()],
  site,
  base,
  outDir,
  markdown: {
    shikiConfig: {
      theme: 'github-light',
    },
  },
  vite: {
    plugins: [ourPalette({ roots: [`${trainRoot}notes-site/src`, `${trainRoot}src`, `${trainRoot}scripts`] }), tailwindcss()],
  },
});

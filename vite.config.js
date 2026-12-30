import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import { globSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { marketMiddleware } from './server/market.mjs'
import { macroMiddleware } from './server/macro.mjs'
import { rampMiddleware } from './server/ramp-ai-index.mjs'
import { indexesMiddleware } from './server/indexes.mjs'
import { sentimentMiddleware } from './server/sentiment.mjs'
import { dailyAnalysisMiddleware } from './server/daily-analysis.mjs'
import { knowledgeProxyGuard } from './server/knowledge/local-access.mjs'
import { knowledgePrivateDeny } from './server/knowledge/private-files.mjs'
import { companyShardsPlugin } from './vite-plugins/companyShards.mjs'
import { companyListPlugin } from './vite-plugins/companyList.mjs'
import { routePreloadPlugin } from './vite-plugins/routePreload.mjs'
import { publicSlicesPlugin } from './vite-plugins/publicSlices.mjs'
import { portfolioReplayPlugin } from './vite-plugins/portfolioReplay.mjs'
import { forwardEtfsPlugin } from './vite-plugins/forwardEtfs.mjs'
import { strategyHealthPlugin } from './vite-plugins/strategyHealth.mjs'
import { cnDeskPlugin } from './vite-plugins/cnDesk.mjs'
import { returnBenchmarksPlugin } from './vite-plugins/returnBenchmarks.mjs'
import { indexPanoramaDirPlugin } from './vite-plugins/indexPanoramaDir.mjs'
import { shortTermReportsPlugin, longTermReportsPlugin } from './vite-plugins/shortTermReports.mjs'
import { slimJsonPlugin } from './vite-plugins/slimJson.mjs'

export default defineConfig(({ command }) => ({
  plugins: [react(), routePreloadPlugin(), shortTermReportsPlugin(), longTermReportsPlugin(), slimJsonPlugin(), companyShardsPlugin(), companyListPlugin(), publicSlicesPlugin(), returnBenchmarksPlugin(), cnDeskPlugin(), forwardEtfsPlugin(), strategyHealthPlugin(), portfolioReplayPlugin(), indexPanoramaDirPlugin(), { name: 'businessweb-market-api', configureServer(server) { server.middlewares.use(marketMiddleware) } },
    { name: 'businessweb-macro-api', configureServer(server) { server.middlewares.use(macroMiddleware) } },
    { name: 'businessweb-ai-token-api', configureServer(server) { server.middlewares.use(rampMiddleware) } },
    { name: 'businessweb-indexes-api', configureServer(server) { server.middlewares.use(indexesMiddleware) } },
    { name: 'businessweb-sentiment-api', configureServer(server) { server.middlewares.use(sentimentMiddleware) } },
    { name: 'businessweb-daily-analysis-api', configureServer(server) { server.middlewares.use(dailyAnalysisMiddleware) } },
    { name: 'private-knowledge-api', configureServer(server) { server.middlewares.use((req, res, next) => knowledgeProxyGuard(req, res, next, process.env.KNOWLEDGE_TOKEN)) } }],
  base: process.env.VITE_BASE_PATH || '/',
  // 研究页按默认导出读取 JSON，保留对象字面量，让压缩器处理未用字段。
  json: command === 'build' ? { namedExports: false, stringify: false } : undefined,
  build: {
    rolldownOptions: {
      preserveEntrySignatures: false,
      output: {
        codeSplitting: {
          // 按压缩前模块大小合并小共享块；首包仍单独打包。
          inlineChunks: { maxSize: 8 * 1024 },
          groups: [
            { name: 'initial', tags: ['$initial'], priority: 10 },
            // 同一组页面才合并研究数据，概览和按需展开的详情各取所需。
            { name: 'study-data', test: /(?:\/features\/strategy-lab\/data\/|\/docs\/research\/).*\.json$/, entriesAware: true },
          ],
        },
      },
    },
    // 字体子集不内联成 base64，避免首屏 CSS 塞入 100KB 级的字体。
    assetsInlineLimit: file => (/\.(woff2?|ttf|otf)$/.test(file) ? false : undefined),
  },
  define: {
    __RESEARCH_QUOTE_FILES__: JSON.stringify(globSync(
      'research/data-refresh-*/{tencent-quotes,yahoo-quote-batch}.json',
      { cwd: fileURLToPath(new URL('./public/', import.meta.url)) },
    ).map(file => '/' + file.replaceAll('\\', '/'))),
    __BUILD_TIME__: JSON.stringify(new Date().toLocaleString('zh-CN', { 
      timeZone: 'Asia/Shanghai',
      year: 'numeric',
      month: '2-digit', 
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit'
    })),
    __VERSION__: JSON.stringify(process.env.npm_package_version || '0.1.0')
  },
  server: { 
    host: true,
    fs: { deny: knowledgePrivateDeny(process.env.KNOWLEDGE_VAULT) },
    proxy: {
      '/api/knowledge': { target: `http://127.0.0.1:${process.env.KNOWLEDGE_PORT || 8789}`, changeOrigin: true,
        headers: { Authorization: `Bearer ${process.env.KNOWLEDGE_TOKEN || ''}` } },
      // Read-only access to the synced cloud library from a local dev page (same-origin for the browser, so no CORS).
      '/remote-knowledge': { target: 'https://business-web-black.vercel.app', changeOrigin: true, rewrite: path => path.replace(/^\/remote-knowledge/, '/api/knowledge') },
      '/api/valuation': { target: `http://127.0.0.1:${process.env.VALUATION_PORT || 8788}`, changeOrigin: true },
      '/api/cls-plate': { target: 'https://business-web-black.vercel.app', changeOrigin: true },
      '/api/company-notes': { target: 'https://business-web-black.vercel.app', changeOrigin: true,
        configure(proxy) { proxy.on('proxyReq', request => request.setHeader('Origin', 'https://business-web-black.vercel.app')) } },
      '/api/market-data/blog': { target: 'https://business-web-black.vercel.app', changeOrigin: true,
        configure(proxy) { proxy.on('proxyReq', request => request.setHeader('Origin', 'https://business-web-black.vercel.app')) } },
      '/api/comments': { target: 'https://business-web-black.vercel.app', changeOrigin: true },
      '/api/ask': { target: 'https://business-web-black.vercel.app', changeOrigin: true },
      '/api/candidates-sync': { target: 'https://business-web-black.vercel.app', changeOrigin: true },
      '/api/proxy': {
        target: 'https://hq.sinajs.cn',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api\/proxy/, ''),
        configure: (proxy, _options) => {
          proxy.on('proxyReq', (proxyReq, req, _res) => {
            // 设置请求头，模拟浏览器请求
            proxyReq.setHeader('Referer', 'https://finance.sina.com.cn')
            proxyReq.setHeader('User-Agent', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36')
          })
        }
      }
    }
  },
  test: {
    // Node 25 起默认开启内置 Web Storage，测试进程里的全局 localStorage 会盖过 jsdom 的实现（读写为 undefined）。
    // 直接 npx vitest 与 npm test（scripts/run-vitest.mjs）走同一处关闭；Node 24（engines）不受影响。
    execArgv: Number(process.versions.node.split('.')[0]) >= 25 ? ['--no-experimental-webstorage'] : [],
    environmentOptions: { jsdom: { url: 'http://localhost' } },
    // 组件测试（.tsx）用 jsdom；纯逻辑测试（.ts/.js）用更轻的 node 环境（CI 上测试步骤是 Pages 部署的主要耗时）。
    // 需要 localStorage 等浏览器能力的 .ts 测试在文件首行写 `// @vitest-environment jsdom`。
    projects: [
      { extends: true, test: { name: 'dom', environment: 'jsdom', include: ['src/**/*.test.tsx'] } },
      { extends: true, test: { name: 'node', environment: 'node', include: ['src/**/*.test.ts', 'server/*.test.ts', 'vite-plugins/**/*.test.js'] } },
    ],
    passWithNoTests: true,
    globals: true,
    setupFiles: ['src/features/grid-trading/testSetup.ts'],
    restoreMocks: true,
    clearMocks: true
  }
}))

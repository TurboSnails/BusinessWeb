import React from 'react'
import { createRoot } from 'react-dom/client'
import { inject } from '@vercel/analytics'
import App from './App'
import { startSky } from './features/sky/useSky'
import { hasFont } from './utils/hasFont'
import { isWarming } from './utils/lazyPage'
import { reopen } from './utils/reopen'
import './index.css'
import './styles/shell.css'
import './styles/ui.css'
import './styles/shanshui.css'
import './features/sky/sky.css'

// Vite 预加载 chunk 失败（通常是部署后旧文件被删）：换掉坏缓存，重新打开拿新版本
window.__started = true
window.addEventListener('vite:preloadError', (e) => { if (!isWarming()) reopen(e.payload) })

// 访问统计（Vercel Web Analytics，不用 cookie，后台可按国家看人数）：只在线上的 Vercel 主站开；
// GitHub Pages 镜像没有 /_vercel/insights 脚本，本地开发也不发
if (import.meta.env.PROD && !location.hostname.endsWith('github.io')) inject({ mode: 'production' })

startSky()

const root = createRoot(document.getElementById('root') as HTMLElement)
root.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
)

// 衬线字体（书和文章用）：苹果设备自带宋体，装了思源宋体的也不用取；其余在首屏之后再取，
// 取到之前由系统字体顶上（@fontsource 已设 font-display: swap）。只用 600 一种字重，700 由浏览器加粗
if (!hasFont('Songti SC', 'Noto Serif CJK SC', 'Source Han Serif SC')) void import('@fontsource/noto-serif-sc/600.css')

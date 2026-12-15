import React from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { reloadOnce } from './components/ErrorBoundary'
import './index.css'
import './styles/shell.css'
import './styles/ui.css'
import './styles/literati.css'

// Vite 预加载 chunk 失败（通常是部署后旧文件被删）：刷新一次拿新版本
window.addEventListener('vite:preloadError', (e) => {
  if (reloadOnce()) e.preventDefault()
})

const root = createRoot(document.getElementById('root') as HTMLElement)
root.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
)

// 标题衬线字体只用 600 一种字重（700 由浏览器加粗）；在首屏渲染后异步加载，不阻塞首屏，
// 加载完成前由系统宋体顶上（@fontsource 已设 font-display: swap）
void import('@fontsource/noto-serif-sc/600.css')

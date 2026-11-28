// notes 站点在 Cloudflare 构建里放在 /note/ 下（见 scripts/build-cloudflare.mjs），那个构建会设置 VITE_NOTES_PATH=/note/；
// Vercel 与 GitHub Pages 的构建没有 /note/，该变量为空。
//
// 这个模块会被 Node 里运行的构建步骤（seo、站点地图相关）间接导入，纯 Node 里 import.meta.env 是 undefined，
// 直接读取它的属性会抛 TypeError，所以先用 typeof 判断。保留 import.meta.env.VITE_xxx 的完整写法，
// 这样 Vite 构建与 vitest 的 stubEnv 仍能识别并替换它。
export const NOTES_PATH: string = (typeof import.meta.env !== 'undefined' ? import.meta.env.VITE_NOTES_PATH || '' : '').trim()

/** 部署了 notes 站点的地址（Cloudflare Pages）。没有 /note/ 的构建（本地开发、Vercel、GitHub Pages）靠它直接跳过去 */
const DEFAULT_NOTES_ORIGIN = 'https://businessweb-c0u.pages.dev'
/** 可用 VITE_NOTES_ORIGIN 覆盖，例如本地调试 notes-site 时设为 http://localhost:4321 */
export const NOTES_ORIGIN: string = (typeof import.meta.env !== 'undefined' ? import.meta.env.VITE_NOTES_ORIGIN || '' : '').trim().replace(/\/+$/, '') || DEFAULT_NOTES_ORIGIN

/**
 * 网格交易入口：有 notes 的构建（Cloudflare）用站内路径；没有 /note/ 的构建直接指向部署了 notes 的站点上的计算器，
 * 点击后整页跳转到那里，不再经过中间页。
 */
export const GRID_TRADING_PATH: string = NOTES_PATH ? `${NOTES_PATH}lab/grid-trading/` : `${NOTES_ORIGIN}/note/lab/grid-trading/`

/** 股市分析 lab（大涨股解读、板块轮动、板块排行），用 # 直接打开某个工具；规则同 GRID_TRADING_PATH */
export const STOCK_LAB_BASE: string = NOTES_PATH ? `${NOTES_PATH}lab/stock/` : `${NOTES_ORIGIN}/note/lab/stock/`
export const STOCK_ANALYSIS_PATH = `${STOCK_LAB_BASE}#stock-analysis`
export const SECTOR_ROTATION_PATH = `${STOCK_LAB_BASE}#sector-rotation`
export const PLATE_RANKING_PATH = `${STOCK_LAB_BASE}#plate-ranking`

/** 以 /note/ 开头的路径由静态托管提供，不属于前端路由，必须整页加载 */
export const isNotesPath = (path: string): boolean => path === '/note' || path.startsWith('/note/')

/** 指数全景：public/index-panorama/ 独立静态页（hash 路由 #/panorama、#/index/<代码>） */
export const INDEX_PANORAMA_PATH = '/index-panorama/'

/** Train 策略：朋友 notes-site 的 ETF 复盘与网格实验页，原样同步在 train/notes-site，构建到 dist/train/（Astro 静态页） */
export const TRAIN_PATH = '/train/'
export const TRAIN_REVIEW_PATH = '/train/lab/etf-review/'

/** 本站自带的独立静态工具页（不属于前端路由，必须整页加载） */
export const isStaticToolPath = (path: string): boolean =>
  path === INDEX_PANORAMA_PATH
  || path === '/train'
  || path.startsWith(TRAIN_PATH)
  || path === '/index-panorama'
  || path.startsWith(`${INDEX_PANORAMA_PATH}#`)
  || path.startsWith(`${INDEX_PANORAMA_PATH}index.html`)

/** 部署 base（Vercel 为 '/'，GitHub Pages 为 '/BusinessWeb/'）；纯 Node 构建步骤里没有 import.meta.env，按 '/' 处理 */
const BASE_URL: string = typeof import.meta.env !== 'undefined' ? import.meta.env.BASE_URL || '/' : '/'

/**
 * 站内静态文件 / 静态页的地址补上部署 base：前端路由的 Link 由 BrowserRouter 的 basename 自动处理，
 * 普通 <a href> 不会，GitHub Pages 上 /index-panorama/ 会落到 github.io 根目录而 404。
 * 只处理以单个 / 开头的站内路径；完整地址、// 协议相对地址、# 锚点原样返回；已带 base 的不重复加。
 */
export function withBase(path: string, base: string = BASE_URL): string {
  if (!path.startsWith('/') || path.startsWith('//')) return path
  const prefix = base.replace(/\/+$/, '')
  if (!prefix || path === prefix || path.startsWith(`${prefix}/`)) return path
  return `${prefix}${path}`
}

/** 完整的 http(s) 地址：不属于前端路由，也必须整页加载 */
export const isAbsoluteUrl = (path: string): boolean => /^https?:\/\//i.test(path)

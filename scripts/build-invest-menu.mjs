// 给不在 React 里的投资页面（/train/、/index-panorama/）生成同一份左侧菜单：public/invest-menu/menu.{js,css}。
// 菜单项来自 src/data/siteMap.ts，图标来自 deskIcons.ts，样式来自 investMenu.css；改了这三处就重跑：
//   node scripts/build-invest-menu.mjs
// 忘了重跑时 scripts/build-invest-menu.test.mjs 会失败。
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'esbuild'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
export const OUT_DIR = join(ROOT, 'public', 'invest-menu')

async function loadMenu() {
  const bundled = await build({
    stdin: {
      resolveDir: ROOT,
      loader: 'tsx',
      contents: `
        import React from 'react'
        import { renderToStaticMarkup } from 'react-dom/server.browser'
        import { ChevronRight, House, Menu, X } from 'lucide-react'
        import { INVEST_DESKS, entryLabel, topLevelLinks } from './src/data/siteMap'
        import { DESK_ICONS } from './src/components/invest-menu/deskIcons'
        const svg = (Icon, className, size) => renderToStaticMarkup(<Icon className={className} size={size} aria-hidden="true" />)
        export default {
          icons: { home: svg(House, 'ivm__icon', 24), arrow: svg(ChevronRight, undefined, 15), menu: svg(Menu, undefined, 17), close: svg(X, undefined, 18) },
          desks: INVEST_DESKS.map(d => ({
            id: d.id, title: d.title, icon: svg(DESK_ICONS[d.id], 'ivm__icon', 24),
            groups: d.groups.map(g => ({ title: g.title, links: topLevelLinks(g).map(l => [l.path, entryLabel(l)]) })).filter(g => g.links.length > 0),
          })),
        }`,
    },
    bundle: true, format: 'esm', write: false, logLevel: 'silent', jsx: 'automatic', define: { 'process.env.NODE_ENV': '"production"' },
  })
  return (await import('data:text/javascript;base64,' + Buffer.from(bundled.outputFiles[0].text).toString('base64'))).default
}

const NOTE = '由 scripts/build-invest-menu.mjs 生成，不要手改'

/** 浏览器端：把菜单填进页面里的 [data-invest-rail]，并让 [data-invest-open] 按钮打开窄屏菜单 */
function client(menu) {
  const script = document.currentScript
  const root = new URL('..', script.src).href
  const current = script.dataset.current
  const exact = script.dataset.exact !== 'false'
  const esc = s => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
  const url = path => esc(/^https?:/.test(path) ? path : root + path.slice(1))
  const here = menu.desks.find(d => d.groups.some(g => g.links.some(l => l[0] === current)))

  const deskHtml = d => {
    const on = d === here
    const body = d.groups.map(g => (d.groups.length > 1 && g.links.length > 1 ? `<p class="ivm__group">${esc(g.title)}</p>` : '') +
      '<ul>' + g.links.map(([path, label]) =>
        `<li><a class="ivm__link" href="${url(path)}"${path === current ? ` aria-current="${exact ? 'page' : 'true'}"` : ''}>${esc(label)}</a></li>`).join('') + '</ul>').join('')
    return `<li class="ivm__desk"${on ? ' data-current="true"' : ''}><div class="ivm__row">` +
      `<a class="ivm__title" href="${url('/invest?section=' + d.id)}"${on ? ' aria-current="true"' : ''}>${d.icon}${esc(d.title)}</a>` +
      `<button type="button" class="ivm__toggle" aria-expanded="${on}" aria-label="${on ? '收起' : '展开'}${esc(d.title)}" data-title="${esc(d.title)}">${menu.icons.arrow}</button>` +
      `</div><div class="ivm__body"${on ? '' : ' hidden'}>${body}</div></li>`
  }
  const html = `<nav class="ivm" aria-label="投资菜单"><a class="ivm__home" href="${url('/invest')}">${menu.icons.home}投资首页</a>` +
    `<ul class="ivm__list ui-tones">${menu.desks.map(deskHtml).join('')}</ul></nav>`
  const fill = host => {
    host.insertAdjacentHTML('beforeend', html)
    host.addEventListener('click', e => {
      const button = e.target.closest('.ivm__toggle')
      if (!button) return
      const open = button.getAttribute('aria-expanded') !== 'true'
      button.setAttribute('aria-expanded', String(open))
      button.setAttribute('aria-label', (open ? '收起' : '展开') + button.dataset.title)
      button.closest('.ivm__desk').querySelector('.ivm__body').hidden = !open
    })
  }

  const rail = document.querySelector('[data-invest-rail]')
  if (rail) {
    fill(rail)
    const item = rail.querySelector('.ivm__link[aria-current]')
    if (item && item.offsetTop + item.offsetHeight > rail.clientHeight) rail.scrollTop = item.offsetTop - rail.clientHeight / 3
  }
  const opener = document.querySelector('[data-invest-open]')
  if (!opener || typeof HTMLDialogElement !== 'function') return
  opener.innerHTML = opener.dataset.investOpen === 'short' ? `${menu.icons.menu}投资` : `${menu.icons.menu}投资菜单${here ? `<span>${esc(here.title)}</span>` : ''}`
  opener.hidden = false
  if (opener.dataset.investOpen === 'short') opener.setAttribute('aria-label', '投资菜单')
  opener.setAttribute('aria-haspopup', 'dialog')
  let sheet
  opener.addEventListener('click', () => {
    if (!sheet) {
      sheet = document.createElement('dialog')
      sheet.className = 'ui-dialog ivs-sheet'
      sheet.setAttribute('aria-label', '投资菜单')
      sheet.innerHTML = `<p class="ivs-sheet__title">投资菜单</p><button type="button" class="ivs-sheet__close" aria-label="关闭菜单">${menu.icons.close}</button>`
      fill(sheet)
      sheet.addEventListener('click', e => { if (e.target === sheet || e.target.closest('.ivs-sheet__close, a')) sheet.close() })
      sheet.addEventListener('close', () => { document.documentElement.style.overflow = '' })
      document.body.append(sheet)
      // 拉宽到左侧菜单出现、按钮消失时，自动关掉
      window.addEventListener('resize', () => { if (sheet.open && !opener.offsetParent) sheet.close() })
    }
    sheet.showModal()
    document.documentElement.style.overflow = 'hidden'
    sheet.querySelector('.ivm__link[aria-current]')?.scrollIntoView({ block: 'center' })
  })
}

// 静态页面各有自己的同名变量（指数全景的 --accent-soft 是金色），所以变量只写在菜单自己的节点上。
const HOST_CSS = `:where(.ivs, .ivs__rail, .ivs__open, .ivs-sheet) {
  --bg-primary: #FCFAF7; --bg-card: #FFFFFF; --text-primary: #352F2B; --text-secondary: #706861;
  --accent-soft: rgba(69, 116, 98, 0.10); --accent-ink: #315F4F; --accent-warm: #DB713F; --accent-warm-soft: rgba(219, 113, 63, 0.11); --warm-ink: #9C4D25;
  --border-subtle: #EDE7E0; --system-gray3: #D7D1C9; --dur-1: 160ms;
  --safe-top: env(safe-area-inset-top, 0px); --safe-bottom: env(safe-area-inset-bottom, 0px);
  --page-max: 1200px; --ivs-rail: 216px; --ivs-max: 1448px; --header-offset: 65px;
}
.ivs__rail, .ivs__rail *, .ivs__open, .ivs-sheet, .ivs-sheet * { box-sizing: border-box; }
.ivs__rail, .ivs-sheet { color: var(--text-primary); font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", system-ui, sans-serif; }
.ivs__open[hidden], .ivm__body[hidden] { display: none; }
.ivm__toggle, .ivs-sheet__close { font: inherit; box-shadow: none; }
.ivs-sheet { border: 0; height: 100%; }
.ivs-sheet::backdrop { background: rgb(53 47 43 / 45%); }
.ivs-sheet__title { margin: 6px 8px 12px; font-size: 18px; font-weight: 650; }
`

export async function render() {
  const menu = await loadMenu()
  const css = readFileSync(join(ROOT, 'src/components/invest-menu/investMenu.css'), 'utf8')
  const ui = readFileSync(join(ROOT, 'src/styles/ui.css'), 'utf8')
  const tones = ui.match(/\.ui-tones > \*[\s\S]*?\n\}/g)
  if (tones?.length !== 4) throw new Error('ui.css 里的 .ui-tones 四色规则变了，请同步修改本脚本')
  return {
    'menu.js': `// ${NOTE}\n;(${client.toString()})(${JSON.stringify(menu)})\n`,
    'menu.css': `/* ${NOTE} */\n${HOST_CSS}${tones.join('\n')}\n${css}`,
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  mkdirSync(OUT_DIR, { recursive: true })
  for (const [name, text] of Object.entries(await render())) writeFileSync(join(OUT_DIR, name), text)
  console.log('[invest-menu] 已生成 public/invest-menu/menu.js、menu.css')
}

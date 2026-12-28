// 给不在 React 里的投资页面（/train/、/index-panorama/）生成同一份左侧菜单：public/invest-menu/menu.{js,css}。
// 菜单项来自 src/data/siteMap.ts，图标来自 deskIcons.ts，样式来自 investMenu.css，
// 颜色变量来自 src/index.css、栏宽来自 invest-theme.css；改了这几处就重跑：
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
        import { ChevronRight, House, Menu, PanelLeftClose, PanelLeftOpen, Search, Star, X } from 'lucide-react'
        import { INVEST_DESKS, entryLabel, topLevelLinks } from './src/data/siteMap'
        import { DESK_ICONS } from './src/components/invest-menu/deskIcons'
        const svg = (Icon, className, size) => renderToStaticMarkup(<Icon className={className} size={size} aria-hidden="true" />)
        export default {
          icons: { home: svg(House, 'ivm__icon', 24), arrow: svg(ChevronRight, undefined, 15), menu: svg(Menu, undefined, 17), close: svg(X, undefined, 18), find: svg(Search, undefined, 16), star: svg(Star, undefined, 14), fold: svg(PanelLeftClose, undefined, 18), unfold: svg(PanelLeftOpen, undefined, 18) },
          desks: INVEST_DESKS.map(d => ({
            id: d.id, title: d.title, icon: svg(DESK_ICONS[d.id], 'ivm__icon', 24),
            groups: d.groups.map(g => ({ title: g.title, links: topLevelLinks(g).map(l => [l.path, entryLabel(l), ...(l.label === entryLabel(l) ? [] : [l.label])]) })).filter(g => g.links.length > 0),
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

  const curAttr = path => (path === current ? ` aria-current="${exact ? 'page' : 'true'}"` : '')
  const linkHtml = (path, label, note) =>
    `<li><a class="ivm__link" href="${url(path)}"${curAttr(path)}>${esc(label)}${note ? `<small>${esc(note)}</small>` : ''}</a></li>`
  // 找功能：按名称、分类名、组名筛选（与 InvestShell 一致）
  const entries = menu.desks.flatMap(d => d.groups.flatMap(g => g.links.map(([path, label, full]) =>
    ({ path, label, desk: d.title, words: [label, full || label, d.title, g.title].map(t => t.toLowerCase()) }))))

  // 我的常用：主站存在本机的收藏（格式见 src/features/pins/store.ts），读不到或格式坏就不显示
  const pins = () => {
    try {
      const list = JSON.parse(localStorage.getItem('live.pins.v1') || '[]')
      if (!Array.isArray(list)) return []
      const seen = new Set()
      return list.filter(p => p && typeof p.path === 'string' && /^\/(?!\/)/.test(p.path) && typeof p.label === 'string' && p.label.trim() !== '')
        .filter(p => !seen.has(p.path) && seen.add(p.path)).slice(0, 12)
    } catch (e) { return [] }
  }
  const pinsHtml = () => {
    const list = pins()
    return list.length ? `<div class="ivm__pins"><p class="ivm__group">${menu.icons.star}我的常用</p><ul>` + list.map(p =>
      `<li><a class="ivm__link" href="${url(p.path)}"${p.path === current && exact ? ' data-here="true"' : ''}>${esc(p.label.slice(0, 40))}</a></li>`).join('') + '</ul></div>' : ''
  }

  const deskHtml = d => {
    const on = d === here
    const body = d.groups.map(g => (d.groups.length > 1 && g.links.length > 1 ? `<p class="ivm__group">${esc(g.title)}</p>` : '') +
      '<ul>' + g.links.map(([path, label]) => linkHtml(path, label)).join('') + '</ul>').join('')
    return `<li class="ivm__desk"${on ? ' data-current="true"' : ''}><div class="ivm__row">` +
      `<a class="ivm__title" href="${url('/invest?section=' + d.id)}"${on ? ' aria-current="true"' : ''}>${d.icon}${esc(d.title)}</a>` +
      `<button type="button" class="ivm__toggle" aria-expanded="${on}" aria-label="${on ? '收起' : '展开'}${esc(d.title)}" data-title="${esc(d.title)}">${menu.icons.arrow}</button>` +
      `</div><div class="ivm__body"${on ? '' : ' hidden'}>${body}</div></li>`
  }
  const fullHtml = () => `<nav class="ivm" aria-label="投资菜单">` +
    `<label class="ivm__find">${menu.icons.find}<input type="search" placeholder="找功能" aria-label="在投资菜单里找功能" autocomplete="off"></label>` +
    `<div class="ivm__found" role="status" hidden></div>` +
    `<div class="ivm__browse"><a class="ivm__home" href="${url('/invest')}">${menu.icons.home}投资首页</a>` +
    `${pinsHtml()}<ul class="ivm__list">${menu.desks.map(deskHtml).join('')}</ul></div></nav>`
  const miniHtml = () => `<nav class="ivm-mini" aria-label="投资菜单">` +
    `<a href="${url('/invest')}" title="投资首页" aria-label="投资首页">${menu.icons.home}</a>` +
    menu.desks.map(d => `<a href="${url('/invest?section=' + d.id)}" title="${esc(d.title)}" aria-label="${esc(d.title)}"${d === here ? ' aria-current="true"' : ''}>${d.icon}</a>`).join('') + '</nav>'

  const find = input => {
    const nav = input.closest('.ivm')
    const typed = input.value.trim()
    const q = typed.toLowerCase()
    const found = nav.querySelector('.ivm__found')
    const hit = typed ? entries.filter(e => e.words.some(w => w.includes(q))) : []
    found.innerHTML = !typed ? '' : hit.length ? '<ul>' + hit.map(e => linkHtml(e.path, e.label, e.desk)).join('') + '</ul>' : `<p>没有叫「${esc(typed)}」的功能，换个词试试。</p>`
    found.hidden = !typed
    nav.querySelector('.ivm__browse').hidden = !!typed
  }
  const wire = host => {
    host.addEventListener('click', e => {
      const button = e.target.closest('.ivm__toggle')
      if (!button) return
      const open = button.getAttribute('aria-expanded') !== 'true'
      button.setAttribute('aria-expanded', String(open))
      button.setAttribute('aria-label', (open ? '收起' : '展开') + button.dataset.title)
      button.closest('.ivm__desk').querySelector('.ivm__body').hidden = !open
    })
    host.addEventListener('input', e => { if (e.target.closest('.ivm__find')) find(e.target) })
    host.addEventListener('keydown', e => {
      if (e.key !== 'Escape' || !e.target.closest('.ivm__find') || !e.target.value) return
      e.preventDefault()
      e.stopPropagation()
      e.target.value = ''
      find(e.target)
    })
  }

  // 左侧栏：可以收成一列图标，选择记在本机（与主站同一个键）
  const rail = document.querySelector('[data-invest-rail]')
  if (rail) {
    let mini = false
    try { mini = localStorage.getItem('live.rail') === 'mini' } catch (e) { /* 读不到就按展开 */ }
    rail.insertAdjacentHTML('beforeend', '<div class="ivs__scroll"></div><button type="button" class="ivs__flip"></button>')
    const scroll = rail.querySelector('.ivs__scroll')
    const flip = rail.querySelector('.ivs__flip')
    const draw = () => {
      if (mini) rail.parentElement.dataset.rail = 'mini'
      else delete rail.parentElement.dataset.rail
      scroll.innerHTML = mini ? miniHtml() : fullHtml()
      const name = mini ? '展开左侧栏' : '收起左侧栏'
      flip.setAttribute('aria-label', name)
      flip.title = name
      flip.innerHTML = mini ? menu.icons.unfold : menu.icons.fold + '收起'
    }
    draw()
    wire(scroll)
    flip.addEventListener('click', () => {
      mini = !mini
      try { if (mini) localStorage.setItem('live.rail', 'mini'); else localStorage.removeItem('live.rail') } catch (e) { /* 存不了就只在这次打开时有效 */ }
      draw()
    })
    // 菜单比屏幕长时，把当前项滚进菜单自己的可视区；不带动整页
    const item = scroll.querySelector('.ivm__link[aria-current]')
    if (item) {
      const r = scroll.getBoundingClientRect()
      const i = item.getBoundingClientRect()
      if (i.top < r.top || i.bottom > r.bottom) scroll.scrollTop += i.top - r.top - r.height / 3
    }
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
      sheet.insertAdjacentHTML('beforeend', fullHtml())
      wire(sheet)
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

/** 取出样式表里某个选择器第一段规则中声明的变量 */
function declared(css, selector) {
  const start = css.indexOf(`\n${selector} {`)
  if (start < 0) throw new Error(`样式表里找不到 ${selector}，请同步修改本脚本`)
  const body = css.slice(start, css.indexOf('\n}', start)).replace(/\/\*[\s\S]*?\*\//g, '')
  return new Map([...body.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map(m => [m[1], m[2].trim()]))
}

/** 清晨、傍晚只改页面底色，主站写成一行规则 */
function skyVars(css, sky) {
  const value = css.match(new RegExp(`:root\\[data-sky='${sky}'\\] \\{ --bg-primary: (#[0-9A-Fa-f]+); \\}`))?.[1]
  if (!value) throw new Error(`找不到 ${sky} 的页面底色，请同步修改本脚本`)
  return new Map([['--bg-primary', value]])
}

// 静态页面各有自己的样式，所以变量只写在菜单自己的节点上，值从主站样式里取，不手抄。
const NODES = ':where(.ivs, .ivs__rail, .ivs__open, .ivs-sheet)'
function hostCss(menuCss) {
  const read = path => readFileSync(join(ROOT, path), 'utf8')
  const index = read('src/index.css')
  const theme = read('src/styles/invest-theme.css')
  const rail = theme.match(/--ivs-rail: [^;]+; --ivs-max: [^;]+;/)?.[0]
  const pageMax = read('src/styles/ui.css').match(/--page-max: [^;]+;/)?.[0]
  if (!rail || !pageMax) throw new Error('找不到 --ivs-rail 或 --page-max，请同步修改本脚本')
  // 菜单样式用到的变量，加上下面几条规则用到的
  const names = [...new Set([...menuCss.matchAll(/var\((--[\w-]+)/g)].map(m => m[1]).concat('--on-accent', '--shade', '--safe-top', '--safe-bottom'))].sort()
  const light = declared(index, ':root')
  const own = ['--page-max', '--ivs-rail', '--ivs-max', '--header-offset']
  const missing = names.filter(n => !light.has(n) && !own.includes(n))
  if (missing.length) throw new Error(`src/index.css 里没有 ${missing.join('、')}`)
  const block = (selector, vars) => {
    const lines = names.filter(n => !own.includes(n) && vars.has(n)).map(n => `  ${n}: ${vars.get(n)};`)
    return lines.length ? `${selector} {\n${lines.join('\n')}\n}\n` : ''
  }
  return block(NODES, light) +
    `${NODES} { ${pageMax} ${rail} --header-offset: 61px; }\n` +
    ['dawn', 'dusk'].map(sky => block(`:root[data-sky='${sky}'] ${NODES}`, skyVars(index, sky))).join('') +
    block(`:root[data-theme='dark'] ${NODES}`, declared(index, ":root[data-theme='dark']")) +
    `.ivs__rail, .ivs__rail *, .ivs__open, .ivs-sheet, .ivs-sheet * { box-sizing: border-box; }
.ivs__rail, .ivs-sheet { color: var(--text-primary); font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", system-ui, sans-serif; }
.ivs__open[hidden], .ivm [hidden] { display: none; }
.ivm__toggle, .ivs-sheet__close { font: inherit; box-shadow: none; }
.ivs__flip { cursor: pointer; }
.ivs-sheet { border: 0; height: 100%; }
.ivs-sheet::backdrop { background: rgb(var(--shade, 24 34 60) / 45%); }
.ivs-sheet__title { margin: 6px 8px 12px; font-size: 18px; font-weight: 650; }
`
}

// 主站手机上从底部导航开菜单，所以藏了这一行；独立页面没有底部导航，要留着按钮
const STANDALONE_CSS = `@media (max-width: 767px) { .ivs > .ivs__main > .ivs__bar { display: block; } }
`

export async function render() {
  const menu = await loadMenu()
  const css = readFileSync(join(ROOT, 'src/components/invest-menu/investMenu.css'), 'utf8')
  return {
    'menu.js': `// ${NOTE}\n;(${client.toString()})(${JSON.stringify(menu)})\n`,
    'menu.css': `/* ${NOTE} */\n${hostCss(css)}${css}${STANDALONE_CSS}`,
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  mkdirSync(OUT_DIR, { recursive: true })
  for (const [name, text] of Object.entries(await render())) writeFileSync(join(OUT_DIR, name), text)
  console.log('[invest-menu] 已生成 public/invest-menu/menu.js、menu.css')
}

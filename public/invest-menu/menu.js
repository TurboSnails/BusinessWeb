// 由 scripts/build-invest-menu.mjs 生成，不要手改
;(function client(menu) {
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
})({"icons":{"home":"<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"24\" height=\"24\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" class=\"lucide lucide-house ivm__icon\" aria-hidden=\"true\"><path d=\"M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8\"></path><path d=\"M3 10a2 2 0 0 1 .709-1.528l7-6a2 2 0 0 1 2.582 0l7 6A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z\"></path></svg>","arrow":"<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"15\" height=\"15\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" class=\"lucide lucide-chevron-right\" aria-hidden=\"true\"><path d=\"m9 18 6-6-6-6\"></path></svg>","menu":"<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"17\" height=\"17\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" class=\"lucide lucide-menu\" aria-hidden=\"true\"><path d=\"M4 5h16\"></path><path d=\"M4 12h16\"></path><path d=\"M4 19h16\"></path></svg>","close":"<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"18\" height=\"18\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" class=\"lucide lucide-x\" aria-hidden=\"true\"><path d=\"M18 6 6 18\"></path><path d=\"m6 6 12 12\"></path></svg>","find":"<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"16\" height=\"16\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" class=\"lucide lucide-search\" aria-hidden=\"true\"><path d=\"m21 21-4.34-4.34\"></path><circle cx=\"11\" cy=\"11\" r=\"8\"></circle></svg>","star":"<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"14\" height=\"14\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" class=\"lucide lucide-star\" aria-hidden=\"true\"><path d=\"M11.525 2.295a.53.53 0 0 1 .95 0l2.31 4.679a2.123 2.123 0 0 0 1.595 1.16l5.166.756a.53.53 0 0 1 .294.904l-3.736 3.638a2.123 2.123 0 0 0-.611 1.878l.882 5.14a.53.53 0 0 1-.771.56l-4.618-2.428a2.122 2.122 0 0 0-1.973 0L6.396 21.01a.53.53 0 0 1-.77-.56l.881-5.139a2.122 2.122 0 0 0-.611-1.879L2.16 9.795a.53.53 0 0 1 .294-.906l5.165-.755a2.122 2.122 0 0 0 1.597-1.16z\"></path></svg>","fold":"<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"18\" height=\"18\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" class=\"lucide lucide-panel-left-close\" aria-hidden=\"true\"><rect width=\"18\" height=\"18\" x=\"3\" y=\"3\" rx=\"2\"></rect><path d=\"M9 3v18\"></path><path d=\"m16 15-3-3 3-3\"></path></svg>","unfold":"<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"18\" height=\"18\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" class=\"lucide lucide-panel-left-open\" aria-hidden=\"true\"><rect width=\"18\" height=\"18\" x=\"3\" y=\"3\" rx=\"2\"></rect><path d=\"M9 3v18\"></path><path d=\"m14 9 3 3-3 3\"></path></svg>"},"desks":[{"id":"plan","title":"今日决策","icon":"<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"24\" height=\"24\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" class=\"lucide lucide-clipboard-check ivm__icon\" aria-hidden=\"true\"><rect width=\"8\" height=\"4\" x=\"8\" y=\"2\" rx=\"1\" ry=\"1\"></rect><path d=\"M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2\"></path><path d=\"m9 14 2 2 4-4\"></path></svg>","groups":[{"title":"市场与仓位","links":[["/invest/daily","每日决策中心"],["/invest/dashboard","投资决策仪表盘"],["/invest/strategy","综合策略"]]}]},{"id":"account","title":"我的持仓","icon":"<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"24\" height=\"24\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" class=\"lucide lucide-chart-pie ivm__icon\" aria-hidden=\"true\"><path d=\"M21 12c.552 0 1.005-.449.95-.998a10 10 0 0 0-8.953-8.951c-.55-.055-.998.398-.998.95v8a1 1 0 0 0 1 1z\"></path><path d=\"M21.21 15.89A10 10 0 1 1 8 2.83\"></path></svg>","groups":[{"title":"持仓与收益","links":[["/invest/returns","收益归因"],["/invest/portfolio-risk","组合底层风险"],["/invest/my-plan?view=local","本机计划"],["/money-freedom","财富自由计算器"]]},{"title":"复查我的判断","links":[["/invest/decision-quality","个人决策质量"],["/invest/review","复盘：还要补什么"]]},{"title":"作者模拟组合与示例","links":[["/invest/my-plan","作者的模拟持仓"],["/investment-plan-2026","2026 投资计划（作者示例）"]]}]},{"id":"lab","title":"选择策略","icon":"<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"24\" height=\"24\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" class=\"lucide lucide-compass ivm__icon\" aria-hidden=\"true\"><path d=\"m16.24 7.76-1.804 5.411a2 2 0 0 1-1.265 1.265L7.76 16.24l1.804-5.411a2 2 0 0 1 1.265-1.265z\"></path><circle cx=\"12\" cy=\"12\" r=\"10\"></circle></svg>","groups":[{"title":"长短线策略与信号","links":[["/invest/strategies","策略总览"],["/invest/my-rules","我的策略"],["/invest/strategy-health","策略失效监测"]]},{"title":"可转债与期权","links":[["/invest/cbond-double-low-guide","可转债双低 · 操作指南"],["/invest/bear-market-options","熊市期权策略对比"]]},{"title":"参考别人的做法","links":[["/invest/blogger-views","博主观点整理"]]}]},{"id":"market","title":"市场动态","icon":"<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"24\" height=\"24\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" class=\"lucide lucide-chart-line ivm__icon\" aria-hidden=\"true\"><path d=\"M3 3v16a2 2 0 0 0 2 2h16\"></path><path d=\"m19 9-5 5-4-4-3 3\"></path></svg>","groups":[{"title":"行情与资金","links":[["/watch","市场快览"],["/pulse","股市热力图"]]},{"title":"财经要闻","links":[["/invest/news","财经热点"],["/invest/polymarket","预测市场"]]},{"title":"事件日历","links":[["/earnings","财报日历"],["/invest/macro-calendar","宏观数据日历"]]},{"title":"宏观与周期","links":[["/monitor","宏观温度"],["/monitor?tab=market-cycle","市场周期"],["/invest/macro-masters","宏观大师"]]}]},{"id":"shortterm","title":"短线复盘","icon":"<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"24\" height=\"24\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" class=\"lucide lucide-zap ivm__icon\" aria-hidden=\"true\"><path d=\"M4 14a1 1 0 0 1-.78-1.63l9.9-10.2a.5.5 0 0 1 .86.46l-1.92 6.02A1 1 0 0 0 13 10h7a1 1 0 0 1 .78 1.63l-9.9 10.2a.5.5 0 0 1-.86-.46l1.92-6.02A1 1 0 0 0 11 14z\"></path></svg>","groups":[{"title":"短线策略与情绪","links":[["/invest/short-term-theme","短线策略回测与情绪分"]]},{"title":"A 股复盘","links":[["/daily-analysis","A股每日复盘"],["/sector-rotation","A 股板块轮动"],["/limit-up-analysis","涨停板块"],["/market-mood","开盘啦"],["/ths-mood","同花顺"]]}]},{"id":"company","title":"选股估值","icon":"<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"24\" height=\"24\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" class=\"lucide lucide-building2 lucide-building-2 ivm__icon\" aria-hidden=\"true\"><path d=\"M10 12h4\"></path><path d=\"M10 8h4\"></path><path d=\"M14 21v-3a2 2 0 0 0-4 0v3\"></path><path d=\"M6 10H4a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-2\"></path><path d=\"M6 21V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v16\"></path></svg>","groups":[{"title":"筛选和跟踪","links":[["/candidates","我的候选池","候选池"]]},{"title":"查公司与财报","links":[["/research-notes","公司研究"],["/invest/screener","全市场选股"],["/invest/us-data","美股数据中心"],["/invest/national-team","国家队持仓"]]},{"title":"估算合理价格","links":[["/dcf","公司估值","DCF 计算器"]]}]},{"id":"midterm","title":"题材跟踪","icon":"<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"24\" height=\"24\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" class=\"lucide lucide-flame ivm__icon\" aria-hidden=\"true\"><path d=\"M12 3q1 4 4 6.5t3 5.5a1 1 0 0 1-14 0 5 5 0 0 1 1-3 1 1 0 0 0 5 0c0-2-1.5-3-1.5-5q0-2 2.5-4\"></path></svg>","groups":[{"title":"中线题材","links":[["/invest/mid-term/ai","AI 主题"],["/invest/mid-term/oncology","定制抗癌"],["/invest/mid-term/adas","智能驾驶"],["/invest/mid-term/robotics","智能机器人"],["/invest/mid-term/cn-semis","中国半导体突破"],["/invest/mid-term/biotech-global","创新药出海"]]},{"title":"产业链与竞争","links":[["/industry-landscape","产业格局"],["/future-trends","主题研究"],["/invest/narrative","市场叙事引擎"],["/invest/ai-token-economics","AI Token 与产业链"]]}]},{"id":"funds","title":"指数基金","icon":"<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"24\" height=\"24\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" class=\"lucide lucide-layers ivm__icon\" aria-hidden=\"true\"><path d=\"M12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83z\"></path><path d=\"M2 12a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 12\"></path><path d=\"M2 17a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 17\"></path></svg>","groups":[{"title":"判断指数贵不贵","links":[["/invest/index-valuation","指数估值"]]},{"title":"挑选 ETF","links":[["/invest/etf","ETF 选品","ETF 类型与风险"]]},{"title":"ETF 信号观察","links":[["/lab/etf-flow","ETF 资金流"],["/lab/etf-uptrend","ETF 主升浪"]]}]},{"id":"backtest","title":"回测验证","icon":"<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"24\" height=\"24\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" class=\"lucide lucide-flask-conical ivm__icon\" aria-hidden=\"true\"><path d=\"M14 2v6a2 2 0 0 0 .245.96l5.51 10.08A2 2 0 0 1 18 22H6a2 2 0 0 1-1.755-2.96l5.51-10.08A2 2 0 0 0 10 8V2\"></path><path d=\"M6.453 15h11.094\"></path><path d=\"M8.5 2h7\"></path></svg>","groups":[{"title":"研究进度与结论","links":[["/invest/strategy-lab","研究中"],["/invest/verified","通过检验"]]},{"title":"ETF 择时实验","links":[["/lab/etf-timing","择时实验"],["/lab/etf-signal-plans","三方案回测"]]},{"title":"网格与交易模拟","links":[["/grid-trading","网格交易"],["/train/","Train 策略"]]},{"title":"选股与组合回测","links":[["/invest/factor-lab","因子实验室"],["/invest/fundamental-quant","基本面量化"],["/lab/portfolio-rebalance","组合再平衡回测"]]}]},{"id":"library","title":"方法与档案","icon":"<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"24\" height=\"24\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" class=\"lucide lucide-book-open ivm__icon\" aria-hidden=\"true\"><path d=\"M12 7v14\"></path><path d=\"M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z\"></path></svg>","groups":[{"title":"入门与投资流程","links":[["/invest/start","从这里开始"],["/invest/playbook","投资分析流程"],["/first-book","我的书"],["/ai/ai-skills","AI 投研 Skills"]]},{"title":"历史报告","links":[["/invest/bond-fund-report","债基研究报告（存档）"]]},{"title":"已舍弃","links":[["/trading-philosophy","道与术（短线策略）"],["/investment-strategy","综合投资策略框架"],["/mainland-investment-targets","A 股观察池（AI 扩散）"],["/lab/etf-macd-good","创业板择时名单"],["/lab/etf-hs300-timing","沪深 300 择时名单"],["/lab/etf-watch-pool","行业观察池"]]}]}]})

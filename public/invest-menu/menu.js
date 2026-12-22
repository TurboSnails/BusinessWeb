// 由 scripts/build-invest-menu.mjs 生成，不要手改
;(function client(menu) {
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
})({"icons":{"home":"<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"24\" height=\"24\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" class=\"lucide lucide-house ivm__icon\" aria-hidden=\"true\"><path d=\"M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8\"></path><path d=\"M3 10a2 2 0 0 1 .709-1.528l7-6a2 2 0 0 1 2.582 0l7 6A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z\"></path></svg>","arrow":"<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"15\" height=\"15\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" class=\"lucide lucide-chevron-right\" aria-hidden=\"true\"><path d=\"m9 18 6-6-6-6\"></path></svg>","menu":"<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"17\" height=\"17\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" class=\"lucide lucide-menu\" aria-hidden=\"true\"><path d=\"M4 5h16\"></path><path d=\"M4 12h16\"></path><path d=\"M4 19h16\"></path></svg>","close":"<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"18\" height=\"18\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" class=\"lucide lucide-x\" aria-hidden=\"true\"><path d=\"M18 6 6 18\"></path><path d=\"m6 6 12 12\"></path></svg>"},"desks":[{"id":"plan","title":"持仓与风控","icon":"<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"24\" height=\"24\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" class=\"lucide lucide-chart-pie ivm__icon\" aria-hidden=\"true\"><path d=\"M21 12c.552 0 1.005-.449.95-.998a10 10 0 0 0-8.953-8.951c-.55-.055-.998.398-.998.95v8a1 1 0 0 0 1 1z\"></path><path d=\"M21.21 15.89A10 10 0 1 1 8 2.83\"></path></svg>","groups":[{"title":"仓位规则","links":[["/invest/daily","每日决策中心"],["/invest/dashboard","投资决策仪表盘"],["/invest/strategy","综合策略"]]},{"title":"我的投资","links":[["/invest/my-plan?view=local","本机计划"],["/invest/returns","收益归因"],["/invest/portfolio-risk","组合底层风险"],["/invest/decision-quality","个人决策质量"],["/money-freedom","财富自由计算器"]]},{"title":"作者模拟组合与示例","links":[["/invest/my-plan","我的持仓"],["/invest/my-rules","我的策略"],["/investment-plan-2026","2026 投资计划（作者示例）"]]}]},{"id":"company","title":"公司研究","icon":"<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"24\" height=\"24\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" class=\"lucide lucide-building2 lucide-building-2 ivm__icon\" aria-hidden=\"true\"><path d=\"M10 12h4\"></path><path d=\"M10 8h4\"></path><path d=\"M14 21v-3a2 2 0 0 0-4 0v3\"></path><path d=\"M6 10H4a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-2\"></path><path d=\"M6 21V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v16\"></path></svg>","groups":[{"title":"公司研究与数据","links":[["/research-notes","公司研究"],["/invest/us-data","美股数据中心"],["/invest/national-team","国家队持仓"]]},{"title":"公司估值","links":[["/dcf","公司估值"]]},{"title":"候选与决策","links":[["/candidates","我的候选池"]]}]},{"id":"industry","title":"产业链","icon":"<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"24\" height=\"24\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" class=\"lucide lucide-network ivm__icon\" aria-hidden=\"true\"><rect x=\"16\" y=\"16\" width=\"6\" height=\"6\" rx=\"1\"></rect><rect x=\"2\" y=\"16\" width=\"6\" height=\"6\" rx=\"1\"></rect><rect x=\"9\" y=\"2\" width=\"6\" height=\"6\" rx=\"1\"></rect><path d=\"M5 16v-3a1 1 0 0 1 1-1h12a1 1 0 0 1 1 1v3\"></path><path d=\"M12 12V8\"></path></svg>","groups":[{"title":"产业结构与竞争","links":[["/industry-landscape","产业格局"],["/future-trends","主题研究"],["/invest/narrative","市场叙事引擎"],["/invest/ai-token-economics","AI Token 与产业链"]]}]},{"id":"midterm","title":"热门题材","icon":"<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"24\" height=\"24\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" class=\"lucide lucide-flame ivm__icon\" aria-hidden=\"true\"><path d=\"M12 3q1 4 4 6.5t3 5.5a1 1 0 0 1-14 0 5 5 0 0 1 1-3 1 1 0 0 0 5 0c0-2-1.5-3-1.5-5q0-2 2.5-4\"></path></svg>","groups":[{"title":"中线跟踪","links":[["/invest/mid-term/ai","AI 主题"],["/invest/mid-term/oncology","定制抗癌"],["/invest/mid-term/adas","智能驾驶"],["/invest/mid-term/robotics","智能机器人"],["/invest/mid-term/cn-semis","中国半导体突破"],["/invest/mid-term/biotech-global","创新药出海"]]}]},{"id":"market","title":"市场观察","icon":"<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"24\" height=\"24\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" class=\"lucide lucide-chart-line ivm__icon\" aria-hidden=\"true\"><path d=\"M3 3v16a2 2 0 0 0 2 2h16\"></path><path d=\"m19 9-5 5-4-4-3 3\"></path></svg>","groups":[{"title":"市场与周期","links":[["/watch","市场快览"],["/pulse","股市热力图"],["/monitor","宏观温度"],["/monitor?tab=market-cycle","市场周期"],["/invest/macro-masters","宏观大师"],["/invest/polymarket","预测市场"]]},{"title":"A 股复盘","links":[["/daily-analysis","A股每日复盘"],["/sector-rotation","A 股板块轮动"],["/limit-up-analysis","涨停板块"],["/market-mood","开盘啦"],["/ths-mood","同花顺"]]}]},{"id":"news","title":"新闻与事件","icon":"<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"24\" height=\"24\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" class=\"lucide lucide-newspaper ivm__icon\" aria-hidden=\"true\"><path d=\"M15 18h-5\"></path><path d=\"M18 14h-8\"></path><path d=\"M4 22h16a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2H8a2 2 0 0 0-2 2v16a2 2 0 0 1-4 0v-9a2 2 0 0 1 2-2h2\"></path><rect width=\"8\" height=\"4\" x=\"10\" y=\"6\" rx=\"1\"></rect></svg>","groups":[{"title":"新闻热点","links":[["/invest/news","财经热点"]]},{"title":"事件日历","links":[["/invest/macro-calendar","宏观数据日历"],["/earnings","财报日历"]]}]},{"id":"funds","title":"指数与基金","icon":"<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"24\" height=\"24\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" class=\"lucide lucide-layers ivm__icon\" aria-hidden=\"true\"><path d=\"M12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83z\"></path><path d=\"M2 12a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 12\"></path><path d=\"M2 17a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 17\"></path></svg>","groups":[{"title":"指数估值","links":[["/invest/index-valuation","指数估值"]]},{"title":"ETF 研究","links":[["/invest/etf","ETF 选品"]]},{"title":"交易与模拟","links":[["/grid-trading","网格交易"],["/train/","Train 策略"]]},{"title":"债券与期权","links":[["/invest/cbond-double-low-guide","可转债双低 · 操作指南"],["/invest/bear-market-options","熊市期权策略对比"]]}]},{"id":"lab","title":"策略验证","icon":"<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"24\" height=\"24\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" class=\"lucide lucide-flask-conical ivm__icon\" aria-hidden=\"true\"><path d=\"M14 2v6a2 2 0 0 0 .245.96l5.51 10.08A2 2 0 0 1 18 22H6a2 2 0 0 1-1.755-2.96l5.51-10.08A2 2 0 0 0 10 8V2\"></path><path d=\"M6.453 15h11.094\"></path><path d=\"M8.5 2h7\"></path></svg>","groups":[{"title":"研究与检验","links":[["/invest/strategy-lab","研究中"],["/invest/strategy-health","策略失效监测"],["/invest/verified","通过检验"],["/invest/factor-lab","因子实验室"],["/invest/fundamental-quant","基本面量化"],["/lab/portfolio-rebalance","组合再平衡回测"]]},{"title":"ETF 择时实验","links":[["/lab/etf-timing","择时实验"],["/lab/etf-signal-plans","三方案回测"],["/lab/etf-macd-good","创业板择时名单"],["/lab/etf-hs300-timing","沪深300择时名单"]]},{"title":"ETF 信号观察","links":[["/lab/etf-flow","ETF 资金流"],["/lab/etf-uptrend","ETF 主升浪"],["/lab/etf-watch-pool","行业观察池"]]}]},{"id":"library","title":"方法与档案","icon":"<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"24\" height=\"24\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" class=\"lucide lucide-book-open ivm__icon\" aria-hidden=\"true\"><path d=\"M12 7v14\"></path><path d=\"M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z\"></path></svg>","groups":[{"title":"投资方法","links":[["/first-book","我的书"]]},{"title":"研究素材与改进","links":[["/invest/blogger-views","博主观点整理"],["/ai/ai-skills","AI 投研 Skills"],["/invest/review","复盘：还要补什么"]]},{"title":"历史报告","links":[["/invest/bond-fund-report","债基研究报告（存档）"]]},{"title":"已舍弃","links":[["/trading-philosophy","道与术（短线策略）"],["/investment-strategy","综合投资策略框架"],["/mainland-investment-targets","A 股观察池（AI 扩散）"],["/investment-targets","美股观察池"]]}]}]})

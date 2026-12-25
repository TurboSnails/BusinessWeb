// @ts-ignore 测试环境在 Node 中运行，项目未安装 @types/node
import { readFileSync } from 'node:fs'
// @ts-ignore
import { resolve } from 'node:path'
import React from 'react'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { BrowserRouter, MemoryRouter, Route, Routes, useNavigate, type NavigateFunction } from 'react-router-dom'
import { localDay } from '../components/DecisionDialog'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// 公司详情：补全 JSON 失败的降级、同页重试、无效地址；两套估值（综合估值 / 原研究情景）逐处标来源与方向分歧。
// 用仓库真实数据（public/data），只把 data/us.json 换成可控故障。

type UsMode = 'ok' | '503' | 'html'
let usMode: UsMode = 'ok'

const fileResponse = (rel: string): Response => {
  try {
    const text = readFileSync(resolve('public/data', rel), 'utf8')
    return { ok: true, status: 200, json: async () => JSON.parse(text) } as Response
  } catch {
    return { ok: false, status: 404, json: async () => ({}) } as Response
  }
}

// 每日行情刷新会改现价与估值价位，「两套估值方向相反」这类场景会随之消失。
// GRMN（佳明，一家还留着旧研究的公司） 的估值记录与行情报价固定为测试写定时（2026-12-23 刷新后）的数据，其余公司仍用真实数据。
const PINNED_FILE = 'src/pages/__fixtures__/company-valuations-us-pinned.json'
type ValRecord = { code: string; asOf: string; value: object | null; comparison: { priceValue: number }; methods: object[] }
const PINNED: ValRecord[] = JSON.parse(readFileSync(resolve(PINNED_FILE), 'utf8')).records
/** 单个用例改固定样本的三档，或去掉某家的估值记录 */
let pinPatch: Record<string, { low: number; base: number; high: number; kind?: string; date?: string }> = {}
let reportsDown = false
let dropValuation: string | undefined
// 三档在记录里出现三处（取值、主方法、相对现价），校验要求一致，一起改
const patched = (r: ValRecord, v: { low: number; base: number; high: number; kind?: string; date?: string }) => {
  const gap = (n: number) => Math.round((n / r.comparison.priceValue - 1) * 100) / 100
  return {
    value: { ...r.value, ...v },
    comparison: { ...r.comparison, low: gap(v.low), base: gap(v.base), high: gap(v.high) },
    methods: r.methods.map((m, i) => (i === 0 ? { ...m, values: [v.low, v.base, v.high] } : m)),
  }
}
const pinnedValuations = (res: Response): Response => {
  if (!res.ok) return res
  return {
    ...res,
    json: async () => {
      const d = (await res.json()) as { asOf: string; records: ValRecord[] }
      // 记录的 asOf 须与文档一致才会通过校验；固定记录都是未定期限情景，改 asOf 不影响价位
      const byCode = new Map(PINNED.map(r => {
        const patch = pinPatch[r.code]
        return [r.code, { ...r, asOf: d.asOf, ...(patch ? patched(r, patch) : {}) }]
      }))
      return { ...d, records: d.records.filter(r => r.code !== dropValuation).map(r => byCode.get(r.code) ?? r) }
    },
  } as Response
}
vi.mock('../data/companyMarketSnapshot.json', async importOriginal => {
  // @ts-ignore 测试环境在 Node 中运行
  const fs = await import('node:fs')
  // @ts-ignore
  const path = await import('node:path')
  const quotes = JSON.parse(fs.readFileSync(path.resolve('src/pages/__fixtures__/company-valuations-us-pinned.json'), 'utf8')).quotes
  const actual = (await importOriginal()) as { default: Record<string, unknown> }
  return { default: { ...actual.default, ...quotes } }
})

/** 注入财报记录：空数组 = 财报日未知；不注入则读仓库数据 */
let reports: { market: string; code: string; name: string; date: string }[] | undefined
const reportFile = (rel: string): Response | undefined => {
  if (!reports || (rel !== 'earnings-track.json' && rel !== 'earnings-calendar.json')) return undefined
  const today = localDay()
  const events = reports.map(r => ({
    ...r, period: null, periodEnd: null, forecasts: [],
    result: { asOf: today, epsActual: 1, revenueActual: null, currency: 'USD', source: 'test', revenuePeriodEnd: null },
  }))
  const body = rel === 'earnings-track.json' ? { schemaVersion: 1, asOf: today, events } : { schemaVersion: 1, asOf: today, items: [] }
  return { ok: true, status: 200, json: async () => body } as Response
}

beforeEach(() => {
  usMode = 'ok'
  reports = undefined
  pinPatch = {}
  reportsDown = false
  dropValuation = undefined
  vi.resetModules() // 公司库缓存在模块级，每个用例重新加载
  vi.stubGlobal('scrollTo', () => {})
  vi.stubGlobal('fetch', async (url: string) => {
    const rel = String(url).replace(/^.*?data\//, '')
    const injected = reportFile(rel)
    if (injected) return injected
    if (reportsDown && /^earnings-(track|calendar)\.json$/.test(rel)) return { ok: false, status: 503, json: async () => ({}) } as Response
    if (rel === 'us.json' && usMode === '503') return { ok: false, status: 503, json: async () => ({}) } as Response
    if (rel === 'us.json' && usMode === 'html') return { ok: true, status: 200, json: async () => { throw new SyntaxError("Unexpected token '<'") } } as unknown as Response
    if (rel === 'company-valuations/us.json') return pinnedValuations(fileResponse(rel))
    return fileResponse(rel)
  })
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

let nav: NavigateFunction | undefined
function NavProbe(): null { nav = useNavigate(); return null }

async function renderAt(path: string): Promise<void> {
  const { default: CompanyDetail } = await import('./CompanyDetail')
  render(
    <MemoryRouter initialEntries={[path]}>
      <NavProbe />
      <Routes>
        <Route path="/research-notes/:market/:code" element={<CompanyDetail />} />
      </Routes>
    </MemoryRouter>,
  )
}
const h1 = (name: string | RegExp) => screen.findByRole('heading', { level: 1, name }, { timeout: 15_000 })
const text = (sel: string): string => Array.from(document.querySelectorAll(sel)).map(e => e.textContent ?? '').join(' | ')

describe('补全 JSON 失败：部分数据而非「未找到」', () => {
  it.each<UsMode>(['503', 'html'])('us.json %s：手工 AAPL 仍可打开', async mode => {
    usMode = mode
    await renderAt('/research-notes/us/AAPL')
    expect(await h1('苹果')).toBeTruthy()
  }, 20_000)

  it.each<UsMode>(['503', 'html'])('us.json %s：WEC 显示暂不可用与重试；恢复后同页重试找回', async mode => {
    usMode = mode
    await renderAt('/research-notes/us/WEC')
    expect(await screen.findByText('部分公司数据暂不可用', {}, { timeout: 15_000 })).toBeTruthy()
    expect(screen.queryByText('未找到该公司')).toBeNull()
    expect(screen.getByText(/不代表公司库中没有它/)).toBeTruthy()
    usMode = 'ok'
    fireEvent.click(screen.getByRole('button', { name: '重试' }))
    expect(await h1('WEC能源')).toBeTruthy()
  }, 20_000)

  it('恢复后在同一 SPA 里切到苹果再切回 WEC 能找回（不刷新页面）', async () => {
    usMode = '503'
    await renderAt('/research-notes/us/WEC')
    await screen.findByText('部分公司数据暂不可用', {}, { timeout: 15_000 })
    usMode = 'ok'
    act(() => nav!('/research-notes/us/AAPL'))
    expect(await h1('苹果')).toBeTruthy()
    act(() => nav!('/research-notes/us/WEC'))
    expect(await h1('WEC能源')).toBeTruthy()
  }, 20_000)

  it('有效数据下真正无匹配才显示未找到', async () => {
    await renderAt('/research-notes/us/INVALIDCODE')
    expect(await h1('未找到该公司')).toBeTruthy()
    expect(screen.queryByRole('button', { name: '重试' })).toBeNull()
  }, 20_000)
})

it('沪深详情先呈现研究内容，估值加载后目录与卡片一致', async () => {
  let releaseValuations!: () => void
  const gate = new Promise<void>(resolve => { releaseValuations = resolve })
  vi.stubGlobal('fetch', async (url: string) => {
    const rel = String(url).replace(/^.*?data\//, '')
    if (rel === 'company-valuations/cn.json') await gate
    return fileResponse(rel)
  })
  await renderAt('/research-notes/cn/600519')
  try {
    const status = screen.getByRole('status', { name: '正在加载公司研究' })
    expect(status.querySelectorAll('.skeleton-line').length).toBeGreaterThan(1)
    await h1('贵州茅台')
    expect(text('#company-valuation .ui-card__title')).toBe('综合估值 · 等待数据')
  } finally {
    releaseValuations()
  }
  await waitFor(() => {
    const title = text('#company-valuation .ui-card__title')
    expect(title).toMatch(/^综合估值 · (条件初稿|已复核|等待证据)$/)
    expect(text('.cd-toc--desktop a[href="#company-valuation"]')).toBe(title)
  })
}, 20_000)

describe('按投研问题分组', () => {
  const GROUPS = ['研究结论', '业务与财务', '估值与情景', '风险与反证', '决策与跟踪']
  const groupSections = () => [...document.querySelectorAll<HTMLElement>('.cd-main > [data-cd-group]')]
  const idsIn = (g: HTMLElement) => [...g.querySelectorAll<HTMLElement>('[id]')].map(e => e.id)
  const pos = (g: HTMLElement, id: string) => idsIn(g).indexOf(id)

  it('600519：五个分组按固定顺序，卡片落在对应分组并保持原 id 与顺序', async () => {
    await renderAt('/research-notes/cn/600519')
    await h1('贵州茅台')
    await waitFor(() => expect(document.querySelector('#company-valuation')).toBeTruthy())
    const gs = groupSections()
    expect(gs.map(g => g.getAttribute('data-cd-title'))).toEqual(GROUPS)
    expect(gs.map(g => g.querySelector(':scope > h2')?.textContent)).toEqual(GROUPS)
    const [concl, biz, val, risk, decision] = gs
    const before = (g: HTMLElement, ids: string[]) => {
      const p = ids.map(id => pos(g, id))
      expect(p.every(i => i >= 0), `${ids.join(',')} 都应在 ${g.id}`).toBe(true)
      expect([...p].sort((a, b) => a - b)).toEqual(p)
    }
    before(concl, ['cd-signals'])
    // 一句话结论常驻在标签上方，不随标签切换隐藏，目录里仍归「研究结论」
    const headline = document.getElementById('cd-headline')!
    expect(headline.closest('[hidden]')).toBeNull()
    expect(headline.getAttribute('data-cd-in')).toBe('cd-group-conclusion')
    expect(headline.compareDocumentPosition(concl) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    before(biz, ['cd-profile', 'cd-proscons', 'cd-industry', 'cd-lynch', 'cd-metrics', 'cd-thesis'])
    before(val, ['company-scenarios', 'company-valuation', 'cd-quick-dcf'])
    before(risk, ['cd-risk', 'cd-bullbear'])
    before(decision, ['cd-discipline', 'cd-next', 'cd-asof'])
    // 研究来源/时效提示在结论组，旧估值不得混进结论组
    expect(concl.querySelector('[role="note"].section-archived')).toBeTruthy()
    expect(concl.querySelector('#company-valuation, #company-scenarios')).toBeNull()
    // 行情图锚点链接仍指向三情景
    expect(document.querySelector('#company-scenarios')).toBeTruthy()
  }, 20_000)

  it('目录与正文同层级：分组为一级，子项只含存在的卡片，无死链接', async () => {
    await renderAt('/research-notes/cn/600519')
    await h1('贵州茅台')
    await waitFor(() => expect(document.querySelector('.cd-toc--desktop .cd-toc__group')).toBeTruthy())
    const desktop = document.querySelector('.cd-toc--desktop') as HTMLElement
    const groupLinks = [...desktop.querySelectorAll<HTMLAnchorElement>('.cd-toc__group > a')]
    expect(groupLinks.map(a => a.textContent)).toEqual(GROUPS)
    const hrefs = [...desktop.querySelectorAll<HTMLAnchorElement>('a')].map(a => a.getAttribute('href')!.slice(1))
    for (const id of hrefs) expect(document.getElementById(id), `目录项 #${id} 必须存在`).toBeTruthy()
    // 每个分组的子项都在对应正文分组内
    for (const g of groupSections()) {
      const sub = [...desktop.querySelectorAll<HTMLAnchorElement>(`.cd-toc__group > a[href="#${g.id}"] ~ .cd-toc__sub a`)]
      expect(sub.length).toBeGreaterThan(0)
      for (const a of sub) {
        const el = document.getElementById(a.getAttribute('href')!.slice(1))!
        expect(g.contains(el) || el.getAttribute('data-cd-in') === g.id).toBe(true)
      }
    }
    // 条件块缺失时不出现目录项：沪深没有 AI 之外的 hk 研究报告卡
    if (!document.getElementById('cd-pitfalls')) expect(desktop.querySelector('a[href="#cd-pitfalls"]')).toBeNull()
    if (!document.getElementById('cd-auto')) expect(desktop.querySelector('a[href="#cd-auto"]')).toBeNull()
    // 点击分组目录滚动到分组标题
    const scroll = vi.fn()
    Element.prototype.scrollIntoView = scroll
    fireEvent.click(groupLinks[3])
    expect(scroll).toHaveBeenCalled()
  }, 20_000)

  it('条件块：程序化页警告在结论组，口径与陷阱在决策组，缺失时无目录项', async () => {
    await renderAt('/research-notes/us/WEC')
    await h1('WEC能源')
    const concl = document.getElementById('cd-group-conclusion')!
    const decision = document.getElementById('cd-group-decision')!
    expect(document.getElementById('cd-headline')?.getAttribute('data-cd-in')).toBe('cd-group-conclusion')
    const auto = document.getElementById('cd-auto')
    if (auto) expect(concl.contains(auto)).toBe(true)
    const pit = document.getElementById('cd-pitfalls')
    if (pit) expect(decision.contains(pit)).toBe(true)
    await waitFor(() => {
      const toc = document.querySelector('.cd-toc--desktop')!
      expect(!!toc.querySelector('a[href="#cd-pitfalls"]')).toBe(!!document.getElementById('cd-pitfalls'))
      expect(!!toc.querySelector('a[href="#cd-auto"]')).toBe(!!document.getElementById('cd-auto'))
    })
  }, 20_000)
})

describe('深色块不把失效的数当结论', () => {
  const hero = () => document.querySelector('.cd-hero')!
  it('财报日期没读到：情景淡化，没有涨跌幅与盈亏比，状态格与标题行都写明', async () => {
    reportsDown = true
    await renderAt('/research-notes/us/MSFT')
    await h1('微软')
    await waitFor(() => expect(hero().textContent).toContain('财报日期没读到，无法确认研究是否过期，情景只作参考'))
    expect(hero().querySelector('.cd-odds')).toBeNull()
    expect(hero().querySelector('.rf-up, .rf-down')).toBeNull()
    expect(hero().querySelector('.cd-scenarios.is-muted')).toBeTruthy()
    expect(hero().querySelector('.rf-hero__cells')!.textContent).toContain('研究状态财报日期没读到，无法确认')
    expect(document.querySelector('[data-signal=scenario]')!.textContent).toContain('财报日期没读到')
    expect(document.getElementById('cd-valuation-roles')!.closest('details')!.querySelector('summary')!.textContent).toMatch(/财报日期没读到，只作参考/)
  }, 20_000)
  it('综合估值没有兑现日：重点块改放研究三档，和一句话结论同一套；综合估值只留一句', async () => {
    await renderAt('/research-notes/us/GRMN')
    await h1('佳明')
    await waitFor(() => expect(hero().querySelector('.cd-scenarios')?.getAttribute('data-source')).toBe('research'))
    expect(hero().querySelectorAll('.cd-scenarios__cell')).toHaveLength(3)
    const other = hero().querySelector('.cd-hero__other')!
    expect(other.textContent).toMatch(/程序另算了一套：低 .+ \/ 基准 .+ \/ 高 .+没写哪年能到这个价，没有采用/)
    expect(other.querySelector('a')!.getAttribute('href')).toBe('#company-valuation')
    const line = document.getElementById('cd-valuation-roles')!.closest('details')!.querySelector('summary')!.textContent!
    expect(line).toMatch(/原研究情景|研究情景/)
  }, 20_000)
})

describe('标签与锚点', () => {
  const selected = () => document.querySelector('[role=tab][aria-selected=true]')?.textContent
  const visible = () => [...document.querySelectorAll<HTMLElement>('[role=tabpanel]')].filter(p => !p.hidden).map(p => p.id)
  const foldOf = (id: string) => document.getElementById(id)!.closest('details') as HTMLDetailsElement

  it.each([
    ['cd-metrics', '业务与财务'], ['company-valuation', '估值'], ['company-chart', '估值'], ['cd-analyst-ratings', '估值'],
    ['cd-company-sources', '业务与财务'], ['cd-asof', '跟踪'], ['cd-signals', '结论'], ['cd-group-risk', '风险'],
  ])('直接打开 #%s：切到「%s」并展开所在折叠', async (id, tab) => {
    const scroll = vi.fn()
    Element.prototype.scrollIntoView = scroll
    await renderAt(`/research-notes/us/MSFT#${id}`)
    await h1('微软')
    await waitFor(() => expect(selected()).toBe(tab))
    expect(visible()).toHaveLength(1)
    expect(document.getElementById(id)!.closest('[hidden]')).toBeNull()
    if (!id.startsWith('cd-group')) expect(foldOf(id).open).toBe(true)
    expect(scroll).toHaveBeenCalled()
  }, 20_000)

  it('页内链接与目录切标签，后退前进还原，手动选的标签也记得', async () => {
    await renderAt('/research-notes/us/MSFT')
    await h1('微软')
    expect(selected()).toBe('结论')
    fireEvent.click(screen.getByRole('tab', { name: '风险' }))
    expect(visible()).toEqual(['cd-group-risk'])
    fireEvent.click(document.querySelector('.cd-toc--desktop a[href="#cd-asof"]')!)
    await waitFor(() => expect(selected()).toBe('跟踪'))
    expect(foldOf('cd-asof').open).toBe(true)
    fireEvent.click(document.querySelector('.cd-next-links a[href="#cd-earnings-track"]')!)
    await waitFor(() => expect(selected()).toBe('业务与财务'))
    act(() => nav!(-1))
    await waitFor(() => expect(selected()).toBe('跟踪'))
    act(() => nav!(-1))
    await waitFor(() => expect(selected()).toBe('风险'))
    act(() => nav!(1))
    await waitFor(() => expect(selected()).toBe('跟踪'))
  }, 20_000)

  it('手动改地址栏的 #id 也切标签，再改一次仍有效', async () => {
    window.history.replaceState(null, '', '/research-notes/us/MSFT')
    const { default: CompanyDetail } = await import('./CompanyDetail')
    render(<BrowserRouter><Routes><Route path="/research-notes/:market/:code" element={<CompanyDetail />} /></Routes></BrowserRouter>)
    await h1('微软')
    for (const [id, tab] of [['company-valuation', '估值'], ['cd-asof', '跟踪'], ['cd-metrics', '业务与财务']]) {
      act(() => { window.location.hash = id })
      await waitFor(() => expect(selected()).toBe(tab))
      expect(foldOf(id).open).toBe(true)
    }
    window.history.replaceState(null, '', '/')
  }, 20_000)

  it('左右键、Home、End 切换标签，焦点跟随', async () => {
    await renderAt('/research-notes/us/MSFT')
    await h1('微软')
    const press = (key: string) => fireEvent.keyDown(screen.getByRole('tablist', { name: '公司研究分类' }), { key })
    press('ArrowRight')
    expect(selected()).toBe('业务与财务')
    expect(document.activeElement?.textContent).toBe('业务与财务')
    press('Home'); press('ArrowLeft')
    expect(selected()).toBe('跟踪')
    press('End')
    expect(selected()).toBe('跟踪')
    expect([...document.querySelectorAll<HTMLElement>('.cd-tabs [role=tab]')].filter(t => t.tabIndex === 0)).toHaveLength(1)
  }, 20_000)

  it('换公司：标签与折叠复位，快速 DCF 的输入不带过去', async () => {
    await renderAt('/research-notes/us/MSFT#cd-metrics')
    await h1('微软')
    await waitFor(() => expect(foldOf('cd-metrics').open).toBe(true))
    fireEvent.change(screen.getByLabelText('未来 5 年成长率（%）'), { target: { value: '12' } })
    act(() => nav!('/research-notes/us/AAPL'))
    await h1('苹果')
    expect(selected()).toBe('结论')
    expect(foldOf('cd-metrics').open).toBe(false)
    expect((screen.getByLabelText('未来 5 年成长率（%）') as HTMLInputElement).value).toBe('')
  }, 20_000)

  it('打印前展开全部折叠，打印后还原', async () => {
    await renderAt('/research-notes/us/MSFT')
    await h1('微软')
    const closed = () => document.querySelectorAll('.cd-body details:not([open])').length
    const n = closed()
    expect(n).toBeGreaterThan(5)
    fireEvent(window, new Event('beforeprint'))
    expect(closed()).toBe(0)
    fireEvent(window, new Event('afterprint'))
    expect(closed()).toBe(n)
  }, 20_000)
})

describe('无效地址', () => {
  it('美股代码写错了分类：自动换到公司所在的地址', async () => {
    await renderAt('/research-notes/us/TSM')
    expect(await h1('台积电')).toBeTruthy()
  }, 20_000)

  it('未知市场不回退美股，不打开苹果', async () => {
    await renderAt('/research-notes/invalid/AAPL')
    expect(await h1('无效的公司地址')).toBeTruthy()
    expect(screen.queryByText('苹果')).toBeNull()
  })

  it('/us/%25 不重复解码、不崩溃，显示未找到', async () => {
    await renderAt('/research-notes/us/%25')
    expect(await h1('未找到该公司')).toBeTruthy()
  }, 20_000)
})

describe('两套估值逐处标来源（财报日未知：维持原有行为）', () => {
  beforeEach(() => { reports = [] })
  const srcVal = /综合估值 · \d{4}-\d{2}-\d{2}/
  const expectResearchLabels = (date: string) => {
    const label = `原研究情景 · ${date}`
    expect(text('.cd-rating-src')).toBe(`评级依据：${label}`)
    expect(text('.sig-source')).toContain(label) // 「本站的看法」「按正常情况估」两行
    expect(text('.cc-levels__caption')).toContain(`三情景：${label}`)
  }

  it('GRMN（双模型，固定低档在现价之上）：头部偏离与刻度标综合估值；悲观/低档方向相反进「说法不一样」', async () => {
    // 原研究悲观 $171；把固定样本的低档抬到现价 $281.4 之上，造出「现价低于低档、高于悲观」
    // 只有写明兑现日的估值才画现价位置
    pinPatch = { GRMN: { low: 290, base: 320, high: 360, kind: 'future', date: '2027-12-31' } }
    await renderAt('/research-notes/us/GRMN')
    await h1('佳明')
    await waitFor(() => expect(document.querySelector('.cc-levels__caption')).toBeTruthy())
    expect(text('.cd-premium')).toMatch(/现价低于基准情景价 \d+\.\d%（综合估值 · \d{4}-\d{2}-\d{2}）/)
    expect(text('.cd-scenarios__title')).toMatch(/综合估值/)
    expect(text('.cd-scenarios__outside')).toContain('低于低档价') // 不再与原研究「悲观价」混称
    expect(text('.cd-scenarios__other')).toContain('原研究情景 · 2026-09-21')
    expect(text('.cd-scenarios__other')).toContain('两套各自保留')
    expectResearchLabels('2026-09-21')
    const conflicts = text('.sig-callout')
    expect(conflicts).toMatch(srcVal)
    expect(conflicts).toMatch(/现价低于低档 \$290.*原研究情景 · 2026-09-21：悲观 \$171 距现价 −\d+\.\d%（现价高于悲观）/)
  }, 20_000)

  // 三档相同就是一套：研究日期写进名称，不再称「原研究」，也不提示两套并存
  it.each([['MSFT', '微软'], ['GOOGL', '谷歌-A']])('%s（综合估值与研究情景同一套）：全页一个名称，没有双模型提示与分歧', async (code, name) => {
    await renderAt(`/research-notes/us/${code}`)
    await h1(name)
    await waitFor(() => expect(document.querySelector('.cc-levels__caption')).toBeTruthy())
    await waitFor(() => expect(document.querySelector('#cd-reconcile')).toBeTruthy())
    const label = text('.cd-rating-src').replace('评级依据：', '')
    expect(label).toMatch(/^研究情景 · \d{4}-\d{2}-\d{2}$/)
    const date = label.slice(-10)
    expect(text('.cd-premium')).toContain(`（${label}）`)
    expect(text('.cd-scenarios__title')).toMatch(new RegExp(`研究情景（.*研究日期 ${date}，估值计算日 \\d{4}-\\d{2}-\\d{2}）`))
    expect(text('.sig-source')).toContain(label)
    expect(text('.cc-levels__caption')).toContain(`三情景：${label}`)
    expect(document.querySelector('.cd-scenarios__other')).toBeNull()
    expect(document.querySelectorAll('[data-valuation="valuation"], [data-valuation="research"]')).toHaveLength(1)
    expect(text('.sig-callout')).not.toContain('两套情景')
    // 对账只列一行，写明就是页面三情景
    expect(text('#cd-reconcile')).toContain(`即页面三情景，研究日期 ${date}`)
    for (const old of ['原研究情景', '原研究三情景', '原研究日期', '两套各自保留', '综合估值 · 20', `原研究：${date}`]) expect(document.body.textContent).not.toContain(old)
  }, 20_000)

  it('GRMN（双模型）：基准方向相反（+ 对 −）复用「说法不一样」，评级旁标原研究来源', async () => {
    await renderAt('/research-notes/us/GRMN')
    await h1('佳明')
    await waitFor(() => expect(document.querySelector('.cc-levels__caption')).toBeTruthy())
    expect(text('.cd-premium')).toMatch(/现价低于基准情景价 5\.6%（综合估值 · /)
    expectResearchLabels('2026-09-21')
    const conflicts = text('.sig-callout')
    expect(conflicts).toContain('现价低于基准 $298.07 5.6%')
    expect(conflicts).toContain('原研究情景 · 2026-09-21：基准 $276 距现价 −1.9%（现价高于基准）')
    // 追加分歧后，不再保留「没有互相打架」的说明
    expect(screen.queryByText(/没有互相打架/)).toBeNull()
  }, 20_000)

  it('HPE（综合估值待核）：不显示偏离、不判断方向分歧，但下方仍标原研究来源', async () => {
    await renderAt('/research-notes/us/HPE')
    await h1('慧与')
    await waitFor(() => expect(document.querySelector('.cc-levels__caption')).toBeTruthy())
    expect(document.querySelector('.cd-premium')).toBeNull()
    expect(text('.cd-scenarios__other')).toContain('原研究情景 · 2026-09-21')
    expectResearchLabels('2026-09-21')
    expect(text('.sig-callout')).not.toContain('两套情景')
  }, 20_000)

  it('单模型（没有综合估值记录）：头部即原研究，不出现双模型提示与分歧', async () => {
    dropValuation = 'GRMN'
    await renderAt('/research-notes/us/GRMN')
    await h1('佳明')
    expect(text('.cd-premium')).toContain('（原研究情景 · 2026-09-21）')
    expect(document.querySelector('.cd-scenarios__other')).toBeNull()
    expect(text('.sig-source')).toContain('原研究情景 · 2026-09-21')
    expect(text('.sig-callout')).not.toContain('两套情景')
  }, 20_000)

  it('cn/600519：来源标签同样出现，缺日期时写日期缺失而不编日期', async () => {
    await renderAt('/research-notes/cn/600519')
    await h1('贵州茅台')
    const rating = text('.cd-rating-src')
    expect(rating).toMatch(/^评级依据：(原研究|研究)情景 · (\d{4}-\d{2}-\d{2}|日期缺失)$/)
    expect(text('.sig-source')).toContain(rating.replace('评级依据：', ''))
  }, 20_000)
})

it('首覆盖展示业务假设、原件、估值时点和报告', async () => {
  await renderAt('/research-notes/us/OKTA')
  await h1(/Okta/i)
  expect(text('#cd-thesis')).toMatch(/身份|认证/)
  expect(document.querySelector('#cd-auto')).toBeNull()
  expect(text('#company-scenarios')).toContain('2027')
  expect(document.querySelector('#cd-research-report a')?.getAttribute('href')).toContain('#us-OKTA')
  const link = document.querySelector<HTMLAnchorElement>('#cd-thesis a')
  expect(link?.protocol).toBe('https:')
  expect(link?.textContent).toMatch(/Okta/i)
  expect(link?.rel).toContain('noreferrer')
}, 20_000)

describe('研究早于最近财报：照常显示，不计入方向', () => {
  const rows = () => Object.fromEntries(Array.from(document.querySelectorAll('.sig-table tbody tr')).map(tr => {
    const cells = Array.from(tr.children).map(c => c.textContent ?? '')
    return [cells[0].replace(/(评级依据|原研究情景|研究情景|专题笔记).*$/, ''), cells]
  }))

  it('过期：评级与三情景不参与并写明两个日期，不再制造分歧；对账不计权，图例标财报前', async () => {
    // 固定日期：GRMN 原研究 2026-09-21，财报在其后
    const reported = '2026-10-29'
    reports = [{ market: 'us', code: 'GRMN', name: '佳明', date: reported }]
    await renderAt('/research-notes/us/GRMN')
    await h1('佳明')
    await waitFor(() => expect(document.querySelector('[data-freshness="stale"]')).toBeTruthy(), { timeout: 10_000 })
    await waitFor(() => expect(document.querySelector('.cc-levels__caption')).toBeTruthy())
    const why = new RegExp(`研究早于最近财报（财报日 ${reported} / 研究(定价)?日 \\d{4}-\\d{2}-\\d{2}），更新前仅供参考`)
    for (const id of ['本站的看法', '按正常情况估']) {
      expect(rows()[id][2]).toBe('不算数')
      expect(rows()[id][3]).toMatch(why)
    }
    expect(rows()['按正常情况估'][1]).toMatch(/^基准 [+-]\d+%$/)
    expect(text('.sig-callout')).not.toContain('两套情景')
    expect(text('.cc-levels__caption')).toMatch(/三情景：原研究情景 · \d{4}-\d{2}-\d{2} · 财报前/)
    expect(text('.cc-levels__list')).toContain('基准') // 刻度保留
    expect(text('#cd-reconcile')).not.toMatch(/各方法一致/)
    expect(text('[data-valuation="research"]')).toContain('只作参考，不算数')
    // 综合估值沿用同一份旧倍数、又没有兑现日：只作参考，不标「当前采用」，对账也不计权并写明原因
    const used = document.querySelector('[data-valuation="valuation"]')!
    expect(used.textContent).toContain('仅参考')
    expect(document.body.textContent).not.toContain('当前采用')
    const row = [...document.querySelectorAll('#cd-reconcile tbody tr')].find(tr => tr.textContent?.startsWith('研究估值'))!
    expect(row.textContent).toContain('不计权')
    expect(row.textContent).toMatch(why)
  }, 30_000)

  it('研究晚于财报：照常计入方向，图例不标财报前', async () => {
    reports = [{ market: 'us', code: 'MSFT', name: '微软', date: '2020-01-02' }]
    await renderAt('/research-notes/us/MSFT')
    await h1('微软')
    await waitFor(() => expect(document.querySelector('[data-freshness="current"]')).toBeTruthy(), { timeout: 10_000 })
    await waitFor(() => expect(document.querySelector('.cc-levels__caption')).toBeTruthy())
    expect(rows()['本站的看法'][2]).not.toBe('不算数')
    expect(rows()['按正常情况估'][2]).not.toBe('不算数')
    expect(text('.cc-levels__caption')).not.toContain('财报前')
  }, 30_000)
})

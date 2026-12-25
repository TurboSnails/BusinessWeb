// @ts-ignore 测试环境在 Node 中运行，项目未安装 @types/node
import { readFileSync } from 'node:fs'
// @ts-ignore
import { resolve } from 'node:path'
import React from 'react'
import { render, screen, waitFor, fireEvent, cleanup } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import ResearchNotes from './ResearchNotes'
import CompanyDetail from './CompanyDetail'
import { loadBaseCompanies, loadCompanies, type Company, type Market } from '../data/companies'
import { scenarioPriceText } from '../data/scenarioPrice'

// 手工研究页（不含程序化补全），与原先同步导出的 usCompanies / cnCompanies 等价
const base: Partial<Record<Market, Company[]>> = {}
const findCompany = (market: Market, code: string): Company | undefined => base[market]?.find(c => c.code === code)

// 程序化补全公司（public/data/*.json）的烟雾测试：列表加载、分页、搜索、评级筛选、详情页
beforeAll(async () => {
  base.us = await loadBaseCompanies('us')
  base.cn = await loadBaseCompanies('cn')
  vi.stubGlobal('scrollTo', () => {})
  vi.stubGlobal('fetch', async (url: string) => {
    const u = String(url)
    if (u.includes('data/company-valuations/')) {
      const marketFile = u.split('/').at(-1)!
      const text = readFileSync(resolve('public/data/company-valuations', marketFile), 'utf8')
      return { ok: true, json: async () => JSON.parse(text) } as Response
    }
    const name = u.includes('us.json') ? 'us.json' : u.includes('hk.json') ? 'hk.json' : u.includes('adr.json') ? 'adr.json' : u.includes('lynch.json') ? 'lynch.json' : 'cn.json'
    const text = readFileSync(resolve('public/data', name), 'utf8')
    return { ok: true, json: async () => JSON.parse(text) } as Response
  })
})
afterEach(() => cleanup())

const renderAt = (path: string): void => {
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/research-notes" element={<ResearchNotes />} />
        <Route path="/research-notes/:market/:code" element={<CompanyDetail />} />
      </Routes>
    </MemoryRouter>,
  )
}

describe('补全公司：研究笔记列表与详情', () => {
  it('全库无 present：区间三钮隐藏；未定期限筛选命中真实 undated 记录', async () => {
    renderAt('/research-notes?tab=category&m=us')
    await waitFor(() => expect(screen.getAllByRole('link', { name: /^估值 / }).length).toBeGreaterThan(0))
    expect(screen.queryByRole('button', { name: '低于情景区间' })).toBeNull()
    expect(screen.queryByRole('button', { name: '区间内' })).toBeNull()
    expect(screen.queryByRole('button', { name: '高于情景区间' })).toBeNull()
    expect(screen.getByRole('button', { name: '未定期限' })).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: '未定期限' }))
    await waitFor(() => {
      const links = screen.getAllByRole('link', { name: /^估值 / })
      expect(links.length).toBeGreaterThan(0)
      expect(links.every(link => !/(低估|高估|低于区间|高于区间|接近基准)/.test(link.textContent ?? ''))).toBe(true)
      expect(links.some(link => /粗略估价|估值待核/.test(link.textContent ?? ''))).toBe(true)
    })
  }, 20_000)

  it('URL 已选区间筛选时仍保留该钮与重置，即使当前市场无 present', async () => {
    renderAt('/research-notes?tab=category&m=us&vf=below')
    await waitFor(() => expect(screen.getByRole('button', { name: '低于情景区间' })).toBeTruthy())
    expect(screen.getByRole('button', { name: '低于情景区间' }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.queryByRole('button', { name: '区间内' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /移除估值筛选/ }))
    await waitFor(() => expect(screen.queryByRole('button', { name: '低于情景区间' })).toBeNull())
  }, 20_000)

  it('圆桌复核同时覆盖手工与异步补全，撤回未验证的达标标签', async () => {
    // 百事 12-25 按最新财报重看过：旧的「唯一达标」撤回，旧评级留在存档里
    expect(findCompany('us', 'PEP')?.headline).toContain('「唯一达标」不算数')
    const list = await loadCompanies('us')
    // AES 2026-12 私有化退市、已移出研究池（圆桌条目只作存档），不再在列表里
    expect(list.find(c => c.code === 'AES')).toBeUndefined()
    for (const code of ['CINF', 'OMC']) {
      const company = list.find(c => c.code === code)
      expect(company?.rating).toBe('观察（待重建）')
      expect(company?.scenarios || []).toHaveLength(0)
      expect(company?.metrics.some(([key]) => key === '上轮结论（存档）')).toBe(true)
    }
    // ZTS、CVS、SPGI、UHS 12-25 按最新财报重看过：撤回的那版留在存档里
    for (const code of ['ZTS', 'CVS', 'SPGI', 'UHS']) expect(list.find(c => c.code === code)?.metrics.find(([key]) => key === '上轮评级存档')?.[1], code).toBe('观察（待重建）')
    expect(list.find(c => c.code === 'PEP')?.metrics.some(([key]) => key === '上轮评级存档')).toBe(true)
    // ORCL、MSFT、NVDA 已被新财报研究接管：同一份证据转为存档，写明期别，数字不丢
    expect(list.find(c => c.code === 'ORCL')?.metrics.some(([key]) => key === '上轮存档·一手现金流证据（截至 2026-08-31）')).toBe(true)
    expect(list.find(c => c.code === 'NVDA')?.metrics.some(([key]) => key === '上轮存档·一手现金流证据（截至 2026-07-26）')).toBe(true)
    const archived = list.find(c => c.code === 'MSFT')?.metrics.find(([key]) => key.includes('一手现金流证据'))
    expect(archived?.[0]).toBe('上轮存档·一手现金流证据（截至 2026-06-30）')
    for (const n of ['FY26Q4', '$55.441bn', '$35.802bn', '$19.639bn']) expect(archived?.[1]).toContain(n)
    expect(list.find(c => c.code === 'DUK')?.auto).toBe(true)
  })

  it('标普列表展示研究边界，覆盖说明可从视图切换打开', async () => {
    renderAt('/research-notes?tab=category&m=us')
    expect(screen.getByText(/这里是作者的个人研究笔记/).textContent).toContain('不是买卖建议')
    fireEvent.click(screen.getByRole('button', { name: '覆盖与进度' }))
    expect(screen.getByText(/本地共 \d+ 条研究记录/)).toBeTruthy()
  })

  it('补全候选详情准确区分公告复核和未认证的程序化模型', async () => {
    renderAt('/research-notes/us/OMC')
    await waitFor(() => expect(screen.getByText(/本轮已补充公司公告/)).toBeTruthy())
    expect(screen.getByRole('link', { name: '查看本轮完整报告与一手来源' })).toBeTruthy()
    expect(screen.getByText(/待补充三情景估值表/)).toBeTruthy()
  })

  it('沪深列表加载补全数据，支持搜索与评级筛选、分页', async () => {
    renderAt('/research-notes?tab=category&m=cn')
    await waitFor(() => expect(screen.getByText(/再看 \d+ 家（已显示/)).toBeTruthy(), { timeout: 8000 })
    expect(screen.getByText(/这里是作者的个人研究笔记/).textContent).toContain('数据口径和核验状态见各页说明')
    const box = screen.getByPlaceholderText('搜索公司名称或代码') as HTMLInputElement
    fireEvent.change(box, { target: { value: '宁德时代' } })
    await waitFor(() => expect(screen.getAllByText(/宁德时代/).length).toBeGreaterThan(0))
    expect(screen.queryByText(/再看 \d+ 家（已显示/)).toBeNull()
    fireEvent.change(box, { target: { value: '' } })
    fireEvent.click(screen.getByRole('button', { name: /^回避 \d+/ }))
    await waitFor(() => expect(screen.queryAllByText(/^回避/).length).toBeGreaterThan(0))
  })

  it('美股列表包含标普500 补全公司，程序化页标注为「只粗筛过」并可按成熟度筛选', async () => {
    renderAt('/research-notes?tab=category&m=us')
    await waitFor(() => expect(screen.getByText(/再看 \d+ 家（已显示/)).toBeTruthy(), { timeout: 8000 })
    fireEvent.change(screen.getByPlaceholderText('搜索公司名称或代码'), { target: { value: 'DUK' } })
    await waitFor(() => expect(screen.getAllByText(/杜克能源/).length).toBeGreaterThan(0))
    expect(screen.getAllByText('只粗筛过').length).toBeGreaterThan(0)
    fireEvent.click(screen.getByRole('button', { name: /^数字核对过/ }))
    await waitFor(() => expect(screen.queryAllByText(/杜克能源/)).toHaveLength(0))
  })

  it('补全公司详情页渲染程序化标识、三情景与买入纪律', async () => {
    renderAt('/research-notes/us/DUK')
    await waitFor(() => expect(screen.getAllByText('程序化研究页').length).toBeGreaterThan(0), { timeout: 15000 })
    expect(screen.getAllByText(/Bear/).length).toBeGreaterThan(0)
    expect(screen.getAllByText(/多便宜才考虑/).length).toBeGreaterThan(0)
  }, 20_000)

  it('比亚迪详情页显示本轮复核并替换程序化结论', async () => {
    renderAt('/research-notes/cn/002594')
    await waitFor(() => expect(screen.getByRole('link', { name: '查看本轮完整报告与一手来源' }).getAttribute('href')).toContain('blue-refresh-2026-12-25'), { timeout: 4000 })
    expect(screen.queryByText('程序化研究页')).toBeNull()
    expect(screen.getAllByText(/比亚迪/).length).toBeGreaterThan(0)
  })
})

it('四分类复核在异步补全后仍保留，亏损公司不恢复旧PE价格', async () => {
  const audit = JSON.parse(readFileSync(resolve('public/research/cn-four-sectors-2026-10-07/audit.json'), 'utf8'))
  expect(audit.length).toBe(46)
  expect(audit.reduce((counts: Record<string, number>, row: { sector: string }) => {
    counts[row.sector] = (counts[row.sector] ?? 0) + 1
    return counts
  }, {})).toEqual({ '机器人链': 3, '工程机械': 1, '新能源汽车': 23, 'AI 算力': 19 })
  await loadCompanies('cn')
  for (const row of audit) {
    const company = findCompany('cn', row.code)!
    expect(company).toBeTruthy()
    expect(company.auto).toBe(false)
    expect(company.reviewed).toBe(true)
    expect(company.scenarios?.length).toBe(3)
    if (row.filing.core < 0) {
      expect(row.model).toBeNull()
      expect(company.scenarios?.every(s => scenarioPriceText(s.price).includes('[MISSING]'))).toBe(true)
    }
  }
  const byCode = Object.fromEntries(audit.map((row: { code: string }) => [row.code, row]))
  // 防止千元现金流表与元主指标混用，以及现金支出的列示负号颠倒。
  expect(byCode['002594'].filing.cashCapex / 1e8).toBeCloseTo(447.03066, 4)
  expect(byCode['601138'].filing.fcfProxy / 1e8).toBeCloseTo(-17.00421, 4)
  for (const code of ['688183', '688008', '300308']) {
    expect(byCode[code].notes.eventNotes.length).toBeGreaterThan(0)
    expect(byCode[code].model.certified).toBe(false)
  }
})

describe('林奇分组、港股、导出', () => {
  it('林奇分组视图：类型筛选与护城河证据', async () => {
    renderAt('/research-notes?tab=category&m=cn&v=lynch')
    await waitFor(() => expect(screen.getAllByText('快速增长型').length).toBeGreaterThan(1), { timeout: 8000 })
    fireEvent.click(screen.getByRole('button', { name: /^周期型 \d+/ }))
    await waitFor(() => expect(screen.queryAllByText('周期型').length).toBeGreaterThan(1))
    expect(screen.getByText(/导出当前/)).toBeTruthy()
    // 「数据不足」类型与「待定」关注度可单独筛选
    expect(screen.getByRole('button', { name: /^数据不足 \d+/ })).toBeTruthy()
    expect(screen.getByRole('button', { name: '关注度：待定' })).toBeTruthy()
  })

  it('港股标签页列表可加载并搜索腾讯', async () => {
    renderAt('/research-notes?tab=category&m=hk')
    await waitFor(() => expect(screen.getByPlaceholderText('搜索公司名称或代码')).toBeTruthy(), { timeout: 8000 })
    fireEvent.change(screen.getByPlaceholderText('搜索公司名称或代码'), { target: { value: '腾讯' } })
    await waitFor(() => expect(screen.getAllByText(/腾讯控股/).length).toBeGreaterThan(0), { timeout: 8000 })
  })

  it('详情页渲染林奇分类卡与护城河证据', async () => {
    renderAt('/research-notes/us/DUK')
    await waitFor(() => expect(document.querySelector('#cd-lynch')?.textContent).toMatch(/公司类型：/), { timeout: 8000 })
    expect(screen.getAllByText('定价权').length).toBeGreaterThan(0)
  })

  it('全部公司列表有导出按钮', async () => {
    renderAt('/research-notes?tab=category&m=us')
    const menu = (await screen.findByText('导出名单')).closest('details')!
    expect(menu.open).toBe(false)
    fireEvent.click(menu.querySelector('summary')!)
    await waitFor(() => expect(screen.getAllByText(/导出当前筛选/).length).toBeGreaterThan(0), { timeout: 8000 })
    expect(screen.getAllByText(/导出该市场全部/).length).toBeGreaterThan(0)
  })

  it('美股非标普标签：四组分类', async () => {
    renderAt('/research-notes?tab=category&m=adr')
    await waitFor(() => expect(screen.getAllByText(/台积电/).length).toBeGreaterThan(0), { timeout: 8000 })
    expect(screen.getAllByRole('button', { name: /^中概 \d+/ }).length).toBeGreaterThan(0)
    expect(screen.getAllByRole('button', { name: /^新上市\/热门 \d+/ }).length).toBeGreaterThan(0)
  })

  it('切换市场后筛选被重置：沪深选「优先关注」再切到美股非标普仍有公司', async () => {
    renderAt('/research-notes?tab=category&m=cn')
    await waitFor(() => expect(screen.getByText(/再看 \d+ 家（已显示/)).toBeTruthy(), { timeout: 8000 })
    fireEvent.click(screen.getByRole('button', { name: /^优先关注 \d+/ }))
    fireEvent.click(screen.getByRole('button', { name: '美股非标普' }))
    await waitFor(() => expect(screen.getAllByText(/台积电/).length).toBeGreaterThan(0), { timeout: 8000 })
  })

  it('美股非标普原件复核页：台积电列明估值缺口与完整来源，隐藏旧筛选卡', async () => {
    renderAt('/research-notes/adr/TSM')
    await waitFor(() => expect(screen.getAllByText(/多便宜才考虑/).length).toBeGreaterThan(0), { timeout: 8000 })
    expect(screen.queryByText('程序化研究页')).toBeNull()
    // 估值缺口：情景未折现、未认证；上一轮列的待补证据仍可查
    expect(document.querySelector('#company-scenarios')?.textContent).toMatch(/悲观.*基准.*乐观/s)
    expect(screen.getAllByText(/估值初稿（未认证）/).length).toBeGreaterThan(0)
    expect(screen.getAllByText(/独立第二估值方法/).length).toBeGreaterThan(0)
    // 完整来源：本轮报告定位到台积电一节，上一轮原件复核报告仍可打开
    expect(screen.getByRole('link', { name: '查看本轮完整报告与一手来源' }).getAttribute('href')).toMatch(/holdings-refresh-[\d-]+\/index\.html#adr-TSM$/)
    expect(screen.getByRole('link', { name: '上一轮复核报告（存档）' }).getAttribute('href')).toContain('adr-2026-10-07/TSM.html')
    expect(document.querySelector('#cd-lynch')).toBeNull()
  })

  it('港股手工研究页：建设银行详情页有三情景与买入区，且不再标程序化', async () => {
    renderAt('/research-notes/hk/00939')
    await waitFor(() => expect(screen.getAllByText(/多便宜才考虑/).length).toBeGreaterThan(0), { timeout: 8000 })
    expect(screen.queryByText('程序化研究页')).toBeNull()
    expect(screen.getAllByText(/Bear/).length).toBeGreaterThan(0)
  })

  it('补充覆盖的公司：必和必拓使用本轮原件证据，历史第三方结论不覆盖', async () => {
    renderAt('/research-notes/adr/BHP')
    await waitFor(() => expect(screen.getAllByText(/多便宜才考虑/).length).toBeGreaterThan(0), { timeout: 8000 })
    expect(screen.queryByText('程序化研究页')).toBeNull()
    expect(screen.getAllByText(/原件财务核读/).length).toBeGreaterThan(0)
    expect(screen.getByRole('link', { name: '查看本轮完整报告与一手来源' }).getAttribute('href')).toContain('adr-2026-10-07/BHP.html')
  })

  it('补充覆盖的港股：药明康德详情页可打开', async () => {
    renderAt('/research-notes/hk/02359')
    await waitFor(() => expect(screen.getAllByText(/多便宜才考虑/).length).toBeGreaterThan(0), { timeout: 8000 })
    expect(screen.queryByText('程序化研究页')).toBeNull()
  })
})

it('沪深复核保留未重建公司；安克创新使用最新未认证研究初稿', async () => {
  const manual = findCompany('cn', '603596')!
  expect(manual.scenarios).toHaveLength(3)
  expect(manual.ratioNote).toContain('不认证')
  expect(manual.metrics.some(([k]) => k === '研究复核')).toBe(true)
  expect(manual.discipline?.position).toContain('不提供个人仓位指令')
  const rows = await loadCompanies('cn')
  const dp = rows.find(c => c.code === '300866')!
  // 安克创新已由 2026-10-07 逐家复核页取代 09-30 圆桌结论：有三情景，且标注为未认证
  expect(dp.scenarios).toHaveLength(3)
  expect(dp.auto).toBe(false)
  expect(dp.researchReport).toContain('cn-itucd-2026-10-07')
  expect(dp.ratioNote).toContain('不认证')
  expect(rows.find(c => c.code === '601138')!.ratioNote).toContain('本轮不认证')
})

it('两分类40家公司在初始与异步数据都显示原件复核，亏损公司不恢复旧PE', async () => {
  // 主题桶已从 sector 移到 theme；sector 为中证一级
  const rows = (await loadCompanies('cn')).filter(c => ['自动驾驶', '新材料'].includes(c.theme ?? ''))
  expect(rows.filter(c => c.theme === '自动驾驶')).toHaveLength(21)
  expect(rows.filter(c => c.theme === '新材料')).toHaveLength(19)
  expect(rows.some(c => ['自动驾驶', '新材料'].includes(c.sector))).toBe(false)
  expect(rows.find(c => c.code === '688772')?.sector).toBe('工业') // 珠海冠宇：中证 工业-电池
  for (const company of rows) {
    expect(company.auto).toBe(false)
    // 华阳、伯特利、华友、德赛西威、璞泰来、亚太股份 2026-12-25、26 按三季报复核：10-07 的结论移进存档行
    const reviewed = ['002906', '603596', '603799', '002920', '603659', '002284'].includes(company.code)
    expect(reviewed ? company.metrics.find(([key]) => key === '上轮研究期别')?.[1] : company.asOf).toContain('2026-10-07')
    expect(company.metrics.some(([key]) => key === (reviewed ? '上轮结论存档' : '估值认证'))).toBe(true)
    expect(company.scenarios).toHaveLength(3)
    expect(findCompany('cn', company.code)?.headline).toBe(reviewed ? company.metrics.find(([key]) => key === '上轮结论存档')?.[1] : company.headline)
  }
  for (const code of ['688326', '002036', '688048', '688052', '688126']) {
    expect(rows.find(c => c.code === code)?.scenarios?.every(s => scenarioPriceText(s.price).includes('[MISSING]'))).toBe(true)
  }
  expect(rows.find(c => c.code === '603501')?.name).toBe('豪威集团')
  expect(rows.find(c => c.code === '688779')?.name).toBe('五矿新能')
})

it('沪深研究池提供覆盖范围并保留公司页入口', async () => {
  renderAt('/research-notes?tab=category&m=cn')
  fireEvent.click(screen.getByRole('button', { name: '覆盖与进度' }))
  expect(screen.getByRole('heading', { name: '覆盖范围与「沪深500」的定义' })).toBeTruthy()
  expect(screen.getByText(/没有名为「沪深500」的官方指数/)).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: '评级列表' }))
  await waitFor(() => expect(screen.getByRole('link', { name: /宁德时代 300750/ }).getAttribute('href')).toBe('/research-notes/cn/300750'))
})

it('沪深复核详情不会从历史指标重建被撤回的三情景', async () => {
  renderAt('/research-notes/cn/300866')
  await waitFor(() => expect(screen.getAllByText(/智能硬件类假设/).length).toBeGreaterThan(0))
  expect(screen.getByRole('link', { name: '查看本轮完整报告与一手来源' }).getAttribute('href')).toContain('cn-itucd-2026-10-07')
})

describe('额外综合分类视图', () => {
  it.each(['us', 'cn', 'hk', 'adr'])('%s保留原入口并新增综合分类', async market => {
    renderAt(`/research-notes?tab=category&m=${market}`)
    fireEvent.click(screen.getByRole('button', { name: '综合筛选' }))
    expect(screen.getByRole('button', { name: '评级列表' })).toBeTruthy()
    expect(screen.getByRole('button', { name: '林奇分类' })).toBeTruthy()
    await waitFor(() => expect(screen.getByRole('columnheader', { name: '林奇类型' })).toBeTruthy())
    expect(screen.getByRole('columnheader', { name: '研究评级' })).toBeTruthy()
    expect(screen.getByRole('combobox', { name: '行业' })).toBeTruthy()
  })

  it('综合分类允许公司搜索并显示两套结论，原分类视图不增加列', async () => {
    renderAt('/research-notes?tab=category&m=us&v=combined')
    await waitFor(() => expect(screen.getByRole('textbox', { name: '搜索综合分类' })).toBeTruthy())
    fireEvent.change(screen.getByRole('textbox', { name: '搜索综合分类' }), { target: { value: 'CVS' } })
    await waitFor(() => expect(screen.getByRole('link', { name: '西维斯健康 CVS' })).toBeTruthy())
    expect(screen.getByRole('columnheader', { name: '林奇判断' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '评级列表' }))
    expect(screen.queryByRole('columnheader', { name: '林奇类型' })).toBeNull()
    expect(screen.getByRole('columnheader', { name: '一句话结论' })).toBeTruthy()
  })
})

describe('页面结构：公司库优先，旧链接可用', () => {
  it('默认进入公司库，页签顺序固定', () => {
    renderAt('/research-notes')
    const tabs = screen.getAllByRole('tab')
    expect(tabs.map(b => b.textContent)).toEqual(['公司库', '个股查询', '研究方法', '配置笔记', '历史价位（存档）'])
    expect(screen.getByRole('link', { name: /我的候选池/ }).getAttribute('href')).toBe('/candidates')
    expect(screen.getByRole('group', { name: '市场' })).toBeTruthy()
    expect(screen.getByRole('button', { name: '沪深' })).toBeTruthy()
  })

  it('旧链接映射到新页签', () => {
    renderAt('/research-notes?tab=category&m=watch')
    expect(screen.getByText(/交易观察清单/)).toBeTruthy()
    cleanup()
    renderAt('/research-notes?tab=standard')
    expect(screen.getByText('研究方法 · 林奇两主线 + 巴菲特边界')).toBeTruthy()
    cleanup()
    renderAt('/research-notes?tab=strategy')
    expect(screen.getByText('配置表（300 万示例）')).toBeTruthy()
  })

  it('配置笔记在投资框架与家庭组合之间切换', () => {
    renderAt('/research-notes?tab=notes')
    expect(screen.getByText('被动层 · 压舱石（五格等权）')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '家庭组合 v6' }))
    expect(screen.getByText('配置表（300 万示例）')).toBeTruthy()
    expect(screen.queryByText('被动层 · 压舱石（五格等权）')).toBeNull()
  })
})

describe('公司库手机上先露几家', () => {
  it('评级列表先露 5 家，「再看」一次多 20 家；搜索时露 20 家', async () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('max-width: 640px'), media: q, addEventListener: () => {}, removeEventListener: () => {} }))
    renderAt('/research-notes?tab=companies&m=cn')
    const rows = () => document.querySelectorAll('.rn-company-rows tbody tr').length
    fireEvent.click(await screen.findByRole('button', { name: /^再看 20 家（已显示 5 / }, { timeout: 8000 }))
    expect(rows()).toBe(25)
    fireEvent.change(screen.getByPlaceholderText('搜索公司名称或代码'), { target: { value: '中国' } })
    await waitFor(() => expect(rows()).toBe(20))
    vi.stubGlobal('matchMedia', undefined)
  }, 20_000)
})

describe('公司库首屏压缩：更多筛选与 URL 参数', () => {
  it('行业参数生效并显示可移除标签，清除后恢复', async () => {
    renderAt(`/research-notes?tab=category&m=us&sec=${encodeURIComponent('信息技术')}`)
    await waitFor(() => expect(screen.getByText(/显示 \d+ 家，共 \d+ 家/)).toBeTruthy(), { timeout: 8000 })
    expect(screen.getByText(/更多筛选（1）/)).toBeTruthy()
    expect(screen.getByRole('button', { name: /移除行业筛选 信息技术/ })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '清除筛选' }))
    await waitFor(() => expect(screen.queryByRole('button', { name: /移除行业筛选/ })).toBeNull())
    expect(screen.getByText(/^更多筛选$/)).toBeTruthy()
  })

  it('成熟度在更多筛选内可选，折叠摘要显示条件数', async () => {
    renderAt('/research-notes?tab=category&m=us')
    await waitFor(() => expect(screen.getByPlaceholderText('搜索公司名称或代码')).toBeTruthy(), { timeout: 8000 })
    fireEvent.click(screen.getByText(/^更多筛选/))
    fireEvent.click(screen.getByRole('button', { name: /^数字核对过/ }))
    await waitFor(() => expect(screen.getByText(/更多筛选（1）/)).toBeTruthy())
    expect(screen.getByRole('button', { name: /移除成熟度筛选 数字核对过/ })).toBeTruthy()
  })
})

describe('研究页不构成买卖建议（与书的立场一致）', () => {
  it('公司库与公司详情页都有固定说明，条件价格标为研究假设', async () => {
    renderAt('/research-notes?tab=category&m=us')
    expect(screen.getAllByRole('note').some(n => /不是买卖建议/.test(n.textContent ?? ''))).toBe(true)
    cleanup()
    renderAt('/research-notes/adr/TSM')
    await waitFor(() => expect(screen.getAllByText(/多便宜才考虑/).length).toBeGreaterThan(0), { timeout: 8000 })
    expect(screen.getAllByRole('note').some(n => /盈亏比只比较情景价差/.test(n.textContent ?? ''))).toBe(true)
    expect(screen.queryByText(/小仓位/)).toBeNull()
  })

  it('历史价位与家庭组合 v6 标为已舍弃', () => {
    renderAt('/research-notes?tab=watch')
    expect(screen.getAllByRole('note').some(n => /^已舍弃/.test(n.textContent ?? ''))).toBe(true)
    cleanup()
    renderAt('/research-notes?tab=notes&n=v6')
    expect(screen.getAllByRole('note').some(n => /^已舍弃.*配置笔记/.test(n.textContent ?? ''))).toBe(true)
  })
})

describe('补全 JSON 失败时列表提示部分数据', () => {
  it('us.json 503：提示部分数据、计数不称完整；同页重试恢复后提示消失', async () => {
    vi.resetModules() // 换一份干净的公司库缓存，不影响上面用例
    const realFetch = globalThis.fetch
    let fail = true
    vi.stubGlobal('fetch', async (url: string) => (fail && String(url).endsWith('data/us.json')
      ? ({ ok: false, status: 503, json: async () => ({}) } as Response)
      : realFetch(url)))
    try {
      const { default: FreshResearchNotes } = await import('./ResearchNotes')
      render(
        <MemoryRouter initialEntries={['/research-notes?tab=category&m=us']}>
          <Routes><Route path="/research-notes" element={<FreshResearchNotes />} /></Routes>
        </MemoryRouter>,
      )
      expect(await screen.findByText('部分公司数据暂不可用', {}, { timeout: 15_000 })).toBeTruthy()
      expect(screen.getByText(/显示 \d+ 家，已加载 \d+ 家（部分数据暂不可用）/)).toBeTruthy()
      expect(screen.queryByText(/^显示全部 \d+ 家/)).toBeNull()
      fail = false
      fireEvent.click(screen.getByRole('button', { name: '重试' }))
      await waitFor(() => expect(screen.queryByText('部分公司数据暂不可用')).toBeNull(), { timeout: 15_000 })
      expect(screen.getByText(/^显示全部 \d+ 家/)).toBeTruthy()
    } finally {
      vi.stubGlobal('fetch', realFetch)
    }
  }, 30_000)
})

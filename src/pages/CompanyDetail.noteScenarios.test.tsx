// @ts-ignore 测试环境在 Node 中运行，项目未安装 @types/node
import { readFileSync } from 'node:fs'
// @ts-ignore
import { resolve } from 'node:path'
import React from 'react'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { resolvePageScenarios } from '../components/research/scenarioPrices'
import { noteOverrideFor } from '../data/noteOverrides'

// 专题笔记给了情景价的公司：页首情景卡、「几种算法比一比」里「按正常情况估」、K 线 / 研究价位刻度、估值对账、三情景估值表
// 只用笔记一套数（src/data/noteOverrides.json），原研究情景至多一行披露，不再出现「两套各自保留」。
// 用仓库真实数据（public/data + src/data）。

const fileResponse = (rel: string): Response => {
  try {
    const text = readFileSync(resolve('public/data', rel), 'utf8')
    return { ok: true, status: 200, json: async () => JSON.parse(text) } as Response
  } catch {
    return { ok: false, status: 404, json: async () => ({}) } as Response
  }
}

beforeEach(() => {
  vi.resetModules()
  vi.stubGlobal('scrollTo', () => {})
  vi.stubGlobal('fetch', async (url: string) => fileResponse(String(url).replace(/^.*?data\//, '')))
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

async function renderAt(path: string): Promise<void> {
  const { default: CompanyDetail } = await import('./CompanyDetail')
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/research-notes/:market/:code" element={<CompanyDetail />} />
      </Routes>
    </MemoryRouter>,
  )
}
const text = (sel: string): string => Array.from(document.querySelectorAll(sel)).map(e => e.textContent ?? '').join(' | ')
async function ready(path: string): Promise<void> {
  await renderAt(path)
  await screen.findByRole('heading', { level: 1 }, { timeout: 15_000 })
  await waitFor(() => expect(document.querySelector('.cc-levels__caption')).toBeTruthy(), { timeout: 10_000 })
  await waitFor(() => expect(document.querySelector('#cd-reconcile')).toBeTruthy(), { timeout: 10_000 })
}
/** 去掉披露小字后的页面文字（原研究情景只允许出现在披露里） */
const textWithoutDisclosures = (): string => {
  const clone = document.body.cloneNode(true) as HTMLElement
  clone.querySelectorAll('.sig-disclosure, .cd-scenarios-original').forEach(e => e.remove())
  return clone.textContent ?? ''
}

type Case = {
  market: string; code: string; bar: string
  /** 页首情景卡三档 */
  header: [string, string, string]
  /** 信号表 / 刻度 / 对账里的裸数字写法 */
  nums: [string, string, string]
  ccy: string
  /** 被覆盖的原研究情景（有第二套数时）：只能出现在披露小字里 */
  original?: { line: string; nums: string[] }
}

const CASES: Case[] = [
  { market: 'hk', code: '01801', bar: '≤HK$66.7', header: ['HK$54', 'HK$92', 'HK$139'], nums: ['54', '92', '139'], ccy: 'HKD', original: { line: '原研究情景 2026-10-07：悲观 / 基准 / 乐观 HK$24.25 / HK$40.42 / HK$58.1，已由专题笔记覆盖，本页不再使用', nums: ['24.25', '40.42', '58.1'] } },
  { market: 'adr', code: 'ONC', bar: '≤US$267', header: ['$209', '$384', '$570'], nums: ['209', '384', '570'], ccy: 'USD' },
  {
    market: 'cn', code: '601689', bar: '≤33.7 元', header: ['28.8 元', '43.5 元', '66.2 元'], nums: ['28.8', '43.5', '66.2'], ccy: 'CNY',
    original: { line: '原研究情景 2026-10-07：悲观 / 基准 / 乐观 14.5 元 / 34.41 元 / 66.52 元，已由专题笔记覆盖，本页不再使用', nums: ['14.5', '34.41', '66.52'] },
  },
]

describe('专题笔记有情景价：全页一套情景数', () => {
  it.each(CASES)('$market:$code', async c => {
    await ready(`/research-notes/${c.market}/${c.code}`)
    const label = `专题笔记 · 2026-12-06 · 2:1 研究门槛 ${c.bar}`

    // 页首情景卡
    expect(text('.cd-scenarios__grid')).toBe(`悲观${c.header[0]}基准${c.header[1]}乐观${c.header[2]}`)
    // 不再提示两套数并存
    expect(document.querySelector('.cd-scenarios__other')).toBeNull()
    expect(document.body.textContent).not.toContain('两套各自保留')
    expect(text('.sig-callout')).not.toContain('两套情景')

    // 「几种算法比一比」里「按正常情况估」行：来源与数值都是笔记
    expect(text('.sig-source')).toContain(label)
    expect(text('.sig-source')).not.toContain('原研究情景')
    expect(text('.sig-detail')).toContain(`正常情况值 ${c.nums[1]}；坏的情况 ${c.nums[0]}`)

    // K 线图例 / 研究价位刻度（同一 levels.scenarioSource 与 scenarios）
    expect(text('.cc-levels__caption')).toContain(`三情景：${label}`)
    const levels = text('.cc-levels')
    for (const n of c.nums) expect(levels).toContain(`${n} ${c.ccy}`)

    // 估值对账：笔记三情景为研究族代表、计权；不再列原研究三情景
    const rec = text('#cd-reconcile')
    expect(rec).toContain(`专题笔记三情景${c.ccy} ${c.nums[1]}（${c.nums[0]}–${c.nums[2]}）`)
    expect(rec).toContain(`2:1 研究门槛 ${c.bar}`)
    expect(rec).not.toContain('原研究三情景')
    expect(rec).not.toContain('以研究估值为准')

    // 三情景估值表
    const table = text('#company-scenarios table')
    for (const n of c.nums) expect(table).toContain(n)

    // 原研究情景：至多一行披露，别处不再出现
    if (c.original) {
      expect(text('.sig-disclosure')).toBe(c.original.line)
      expect(text('.cd-scenarios-original')).toBe(`${c.original.line}。`)
      const rest = textWithoutDisclosures()
      for (const n of c.original.nums) expect(rest).not.toContain(n)
    } else {
      expect(document.querySelector('.sig-disclosure')).toBeNull()
    }
  }, 30_000)
})

describe('没有笔记情景的公司：保持原研究情景', () => {
  it('GRMN（无笔记、头部用综合估值，两套数值不同）：两套提示保留，信号表、刻度与对账仍标原研究情景', async () => {
    await ready('/research-notes/us/GRMN')
    expect(text('.cd-scenarios__other')).toBe('下方「几种算法比一比」、K 线图例与研究价位刻度用原研究情景 · 2026-09-21，数值与本卡不同，两套各自保留。')
    expect(text('.sig-source')).toContain('原研究情景 · 2026-09-21')
    expect(text('.cc-levels__caption')).toContain('三情景：原研究情景 · 2026-09-21')
    expect(text('#cd-reconcile')).toContain('原研究三情景')
    expect(text('.cd-scenarios, .sig-table, .cc-levels, #cd-reconcile, #company-scenarios')).not.toContain('专题笔记')
    expect(document.querySelector('.sig-disclosure')).toBeNull()
    expect(text('#cd-reconcile')).not.toContain('专题笔记三情景')
  }, 30_000)

  it('MSFT（无笔记，综合估值与研究情景同一套）：只有一套，不提示两套，也不称原研究情景', async () => {
    await ready('/research-notes/us/MSFT')
    expect(document.querySelector('.cd-scenarios__other')).toBeNull()
    expect(text('.sig-source')).toMatch(/研究情景 · \d{4}-\d{2}-\d{2}/)
    expect(document.body.textContent).not.toMatch(/原研究(三)?情景|两套各自保留/)
    expect(text('.cd-scenarios, .sig-table, .cc-levels, #cd-reconcile, #company-scenarios')).not.toContain('专题笔记')
  }, 30_000)

  it('cn:688235（笔记只指 H 股）：本页 A 股不套笔记情景', async () => {
    // 百济神州 A 股没有可用的三档价，页面不画价位刻度
    await renderAt('/research-notes/cn/688235')
    await screen.findByRole('heading', { level: 1 }, { timeout: 15_000 })
    await waitFor(() => expect(document.querySelector('.sig-source, #company-scenarios')).toBeTruthy(), { timeout: 10_000 })
    expect(text('.sig-source')).not.toContain('专题笔记')
    expect(text('.cc-levels__caption')).not.toContain('专题笔记')
    expect(text('#cd-reconcile')).not.toContain('专题笔记三情景')
    expect(document.querySelector('.sig-disclosure')).toBeNull()
  }, 30_000)
})

describe('resolvePageScenarios', () => {
  const research = [
    { name: '悲观', price: { status: 'ok' as const, value: 50.27, currency: 'CNY' as const } },
    { name: '基准', price: { status: 'ok' as const, value: 103.22, currency: 'CNY' as const } },
    { name: '乐观', price: { status: 'ok' as const, value: 168.9, currency: 'CNY' as const } },
  ]

  it('无笔记 / 笔记只指另一地上市 / 笔记不估值：原研究情景原样', () => {
    for (const note of [undefined, noteOverrideFor('cn', '688235'), noteOverrideFor('cn', '603728')]) {
      const s = resolvePageScenarios({ note, research, researchAsOf: '2026-10-07', currency: 'CNY' })
      expect(s.source).toBe('research')
      expect(s.scenarios).toBe(research)
      expect(s.label).toBe('原研究情景 · 2026-10-07')
      expect(s.originalLine).toBeUndefined()
    }
  })

  it('笔记有情景：三档换成笔记，原研究一行披露', () => {
    const s = resolvePageScenarios({ note: noteOverrideFor('cn', '601689'), research, researchAsOf: '2026-10-07', currency: 'CNY' })
    expect(s.source).toBe('note')
    expect(s.scenarios?.map(x => x.price.value)).toEqual([28.8, 43.5, 66.2])
    expect(s.label).toBe('专题笔记 · 2026-12-06 · 2:1 研究门槛 ≤33.7 元')
    expect(s.asOf).toBe('2026-12-06')
    expect(s.originalLine).toBe('原研究情景 2026-10-07：悲观 / 基准 / 乐观 50.27 元 / 103.22 元 / 168.9 元，已由专题笔记覆盖，本页不再使用')
  })

  it('原研究已撤回（[MISSING]）：不披露第二套', () => {
    const missing = research.map(r => ({ name: r.name, price: { status: 'missing' as const, value: null, currency: null, note: '撤回旧情景价格' } }))
    const s = resolvePageScenarios({ note: noteOverrideFor('cn', '601689'), research: missing, researchAsOf: '2026-10-07', currency: 'CNY' })
    expect(s.originalLine).toBeUndefined()
  })
})

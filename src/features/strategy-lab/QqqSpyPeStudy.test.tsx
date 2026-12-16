import React from 'react'
import fs from 'node:fs'
import path from 'node:path'
import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import { LAB_STUDIES } from '../../pages/StrategyLab'
import { STRATEGY_SUMMARY } from './data/strategy-summary'
import QqqSpyPeStudy, { QQQ_PE } from './QqqSpyPeStudy'

const DIR = path.resolve(__dirname, '../../../docs/research/qqq-spy-pe-2026-12-16')
/** 读 CSV（可能是 CRLF），按列名取一行 */
function csvRow(file: string, where: Record<string, string>): Record<string, string> {
  const [head, ...lines] = fs.readFileSync(path.join(DIR, file), 'utf8').split(/\r?\n/).filter(Boolean)
  const keys = head.split(',')
  const rows = lines.map(l => Object.fromEntries(l.split(',').map((v, i) => [keys[i], v])))
  const hit = rows.filter(r => Object.entries(where).every(([k, v]) => r[k] === v))
  expect(hit, JSON.stringify(where)).toHaveLength(1)
  return hit[0]
}
const part = (key: string) => QQQ_PE.parts.find(p => p.key === key)!
const row = (key: string, label: string, period: string) => part(key).rows.find(r => r.label === label && r.period === period)!

describe('研究中 · L-148 QQQ / SPY 估值差系列', () => {
  it('七组都在，都不通过；主检验与双高用的是信号规则本身，不是事后平均仓位的对照', () => {
    expect(QQQ_PE.parts.map(p => p.key)).toEqual(['main', 'dual', 'triple', 'memory', 'ma', 'cross', 'defense'])
    for (const p of QQQ_PE.parts) expect(p.pass, p.key).toBe(false)
    const timing = csvRow('strategies.csv', { period: 'all', signal: 'gap', strategy: 'timing' })
    expect(row('main', 'PE 差高位时一半 SPY、一半短债', '全期').cagr).toBeCloseTo(Number(timing.cagr) * 100, 2)
    const dual = csvRow('dual/strategies.csv', { scenario: 'main', period: 'all', strategy: 'dual' })
    expect(row('dual', '两项都高位时一半 SPY、一半短债', '全期').cagr).toBeCloseTo(Number(dual.cagr) * 100, 2)
    const hm = csvRow('forward.csv', { period: 'all', horizon: '12', signal: 'gap', group: 'high_minus_nonhigh' })
    expect(part('main').takeaway).toContain((Number(hm.spy_ann) * 100).toFixed(2))
    const a = csvRow('defense/summary.csv', { interval: 'full', variant: 'base', scheme: 'A' })
    expect(row('defense', '方案 A：均线下 50% QQQ + 50% 短债', '全期（2000-2026）').cagr).toBeCloseTo(Number(a.CAGR) * 100, 2)
    // 页面文字统一用「−」
    for (const p of QQQ_PE.parts) expect(p.takeaway, p.key).not.toMatch(/(^|[^\w.])-\d/)
    expect(QQQ_PE.overall).toContain('不改仓位规则')
  })

  it('卡片列出七组，每组一张表；写明数据口径的折扣与综合策略页的用途', () => {
    render(<MemoryRouter><QqqSpyPeStudy /></MemoryRouter>)
    const card = screen.getByTestId('lab-qqq-spy-pe')
    expect(card.textContent).toContain('超预算 · 用户要求')
    expect(within(screen.getByTestId('lab-qqq-spy-pe-parts')).getAllByRole('listitem')).toHaveLength(7)
    for (const p of QQQ_PE.parts) {
      expect(within(screen.getByTestId(`lab-qqq-spy-pe-table-${p.key}`)).getAllByRole('row')).toHaveLength(p.rows.length + 1)
    }
    const caveat = screen.getByTestId('lab-qqq-spy-pe-caveat')
    expect(caveat.textContent).toContain('Multpl')
    expect(within(caveat).getByRole('link').getAttribute('href')).toBe('/invest/strategy')
  })

  it('登记在研究中「牛市后期」，有汇总条目 L-148', () => {
    const s = LAB_STUDIES.find(x => x.id === 'lab-qqq-spy-pe')!
    expect([s.tab, s.group, s.status]).toEqual(['late', 'heat', 'fail'])
    expect(STRATEGY_SUMMARY.find(x => x.id === 'L-148')?.link?.hash).toBe('lab-qqq-spy-pe')
  })
})

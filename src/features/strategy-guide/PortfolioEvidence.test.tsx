import { existsSync, readFileSync } from 'node:fs'
import { cleanup, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, expect, it } from 'vitest'
// @ts-expect-error 复用登记簿的 Node 解析器
import { buildRegistry } from '../../../scripts/lib/research-registry.mjs'
import { reportBase } from '../research-registry/candidateReviews'
import type { RegistryRow } from '../research-registry/model'
import { PortfolioEvidence } from './PortfolioEvidence'

const source = (file: string) => readFileSync('docs/research/' + file, 'utf8')
const rows: RegistryRow[] = buildRegistry(source('LEDGER.md'), source('short-term-studies.csv'), { fileExists: existsSync }).rows
const title = '作者模拟组合与重测依据 · 为什么不按收益排名选'

function open(studies = rows, registryIssue?: string) {
  render(<MemoryRouter><PortfolioEvidence rows={studies} registryIssue={registryIssue} /></MemoryRouter>)
  const details = screen.getByText(title).closest('details')!
  details.open = true
  return within(details)
}

afterEach(cleanup)

it('把四个起点的收益、回撤和原目标判定按情景并排展示', () => {
  const evidence = open()
  const table = within(evidence.getByRole('table', { name: '相对同市场同比例持有（百分点）' }))
  expect(table.getAllByRole('columnheader').map(cell => cell.textContent)).toEqual([
    '起点', '按更现实成本', '同时去掉 A 股与转债超额',
  ])
  const expected = [
    ['2006 年', '年化多 0.25回撤浅 19.6达标', '年化多 0.17回撤浅 12.3达标'],
    ['2010 年', '年化少 0.32回撤浅 2.0达标', '年化少 0.83回撤浅 0.4未达标'],
    ['2016 年', '年化少 0.71回撤浅 2.0达标', '年化少 0.91回撤浅 0.4未达标'],
    ['2020 年', '年化少 0.05回撤浅 1.6达标', '年化少 1.13回撤浅 0.4未达标'],
  ]
  expect(table.getAllByRole('row').slice(1).map(row => [
    within(row).getByRole('rowheader').textContent,
    ...within(row).getAllByRole('cell').map(cell => cell.textContent),
  ])).toEqual(expected)
  expect(evidence.getByText(/原目标要求/).textContent).toContain('最多落后基准 1 个百分点')
  expect(evidence.getByText(/这组压力测试/).textContent).toContain('判断单项策略的增量，还要单独替换该策略')
  expect(evidence.getByRole('link', { name: '作者的模拟规则' }).getAttribute('href')).toBe('/invest/my-rules')
})

it('区分短窗口的模拟与基金历史收益、实际成交和 2008 年压力测试', () => {
  const evidence = open()
  const shortWindow = evidence.getByText(/2020 年窗口自 2019 年 12 月 31 日起算/).textContent
  expect(shortWindow).toContain('80% 美股、10% 转债和 10% A 股')
  expect(shortWindow).toContain('到 2020 年 12 月仍用 AQR 模拟，2021 年 1 月起改用 DBMF 和 KMLM 的基金历史收益')
  expect(shortWindow).toContain('L-152 合成净值代表红利低波与四宽基')
  expect(shortWindow).toContain('无法核实五部分各自的实际成交和结算')
  const longWindows = evidence.getByText(/2008 年跌幅来自单独的历史压力测试/).textContent
  expect(longWindows).toContain('80% 美股和 20% A 股历史代理，无转债')
  expect(longWindows).toContain('换汇、税、场内溢价和购买渠道费用仍未计入')
})

it.each([
  ['四宽基原登记被替换', rows.map(row => row.key === 'L-056' ? { ...row, title: '修订' } : row), undefined, 'L-056'],
  ['转债独立前推缺失', rows.filter(row => row.key !== 'L-093#2'), undefined, 'L-093#2'],
  ['缺少 L-157', rows.filter(row => row.key !== 'L-157'), undefined, '缺少登记 L-157'],
  ['缺少 L-158', rows.filter(row => row.key !== 'L-158'), undefined, '缺少登记 L-158'],
  ['L-158 更正', rows.map(row => row.key === 'L-158' ? { ...row, conclusion: '撤回结论' } : row), undefined, 'L-158'],
  ['来源异常', rows, '登记簿读取异常', '登记簿读取异常'],
] as const)('%s 时撤下演示和结论，只保留核查入口', (_, studies, issue, message) => {
  const evidence = open(studies, issue)
  expect(evidence.getByText(/组合证据待核对/).textContent).toContain(message)
  expect(evidence.queryByRole('table')).toBeNull()
  expect(evidence.queryByText(/三个主候选|三个窗口|2008 年级别|40%/)).toBeNull()
  expect(evidence.queryByRole('link', { name: '作者的模拟规则' })).toBeNull()
  expect(evidence.getByRole('link', { name: 'L-157 重测报告' }).getAttribute('href')).toBe(reportBase + 'full-rebacktest-2026-12-22/RESULTS.md')
  expect(evidence.getByRole('link', { name: 'L-158 复核' }).getAttribute('href')).toBe(reportBase + 'role-portfolio-2026-12-23/RESULTS.md')
  expect(evidence.getByRole('link', { name: 'L-158 登记' }).getAttribute('href')).toContain('q=%3DL-158')
})

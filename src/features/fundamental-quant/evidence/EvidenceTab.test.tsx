import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useEvidence } from '../data'
import { EvidenceTab } from './EvidenceTab'
import { evidenceFixture } from './__fixtures__/evidence'

vi.mock('../data', () => ({ useEvidence: vi.fn() }))
const mockedUseEvidence = vi.mocked(useEvidence)
afterEach(() => { cleanup(); vi.resetAllMocks() })

describe('因子证据页签', () => {
  it('覆盖加载、错误与空状态', () => {
    mockedUseEvidence.mockReturnValue({ state: 'loading' })
    const { rerender } = render(<EvidenceTab />)
    expect(screen.getByRole('status').textContent).toContain('正在读取')
    mockedUseEvidence.mockReturnValue({ state: 'error' })
    rerender(<EvidenceTab />)
    expect(screen.getByRole('alert').textContent).toContain('无法读取')
    mockedUseEvidence.mockReturnValue({ state: 'ok', data: { ...evidenceFixture, items: [] } })
    rerender(<EvidenceTab />)
    expect(screen.getByText('暂无因子证据记录。')).toBeTruthy()
  })

  it('只列因子和中性对照，保留缺失值并按族筛选', () => {
    mockedUseEvidence.mockReturnValue({ state: 'ok', data: evidenceFixture })
    render(<EvidenceTab />)
    expect(screen.queryByRole('button', { name: '惊喜 + 换手稳定 + 价值' })).toBeNull()
    expect(screen.getAllByText('—').length).toBeGreaterThan(0)
    expect(screen.getByText(/探索区（2005/).textContent).toContain('确认结论见判定栏')
    expect(screen.getByText(/不足整年的区间/).textContent).toContain('未做年化')
    expect(screen.getByText('判定徽标是什么意思')).toBeTruthy()
    expect(screen.getByText('无增量')).toBeTruthy()
    expect(document.querySelector('.fq-ev-intro')?.textContent).toMatch(/70%/)
    expect(document.querySelector('.fq-ev-conclusion')?.textContent).toContain('惊喜 + 换手稳定 + 价值')
    fireEvent.change(screen.getByLabelText('按族筛选'), { target: { value: '盈余惊喜' } })
    const rows = document.querySelectorAll('.fq-ev-table tbody tr')
    expect(rows).toHaveLength(1)
    expect(rows[0].textContent).toContain('盈余惊喜')
    expect(screen.getByRole('heading', { name: '盈余惊喜：历史序列' })).toBeTruthy()
  })

  it('组合通过不计入单因子总数，同时保留待确认和证据不足两种状态', () => {
    const items = evidenceFixture.items.map(item => {
      if (item.kind === 'preset') return { ...item, verdict: 'lockbox_passed' as const }
      if (item.key === 'cn_ep_ttm') return { ...item, verdict: 'lockbox_weak' as const }
      return item
    })
    mockedUseEvidence.mockReturnValue({ state: 'ok', data: { ...evidenceFixture, items } })
    render(<EvidenceTab />)
    const card = screen.getByTestId('fq-ev-verdict')
    expect(card.textContent).toContain('尚无单因子通过锁箱检验')
    expect(card.textContent).toContain('方向对，证据不够')
    expect(card.textContent).toContain('锁箱待确认')
    expect(card.textContent).not.toContain('换手稳定')
    expect(card.textContent).toContain('3 个')
  })

  it('行业中性对照与原因子同键时仍打开自己的详情', () => {
    mockedUseEvidence.mockReturnValue({ state: 'ok', data: evidenceFixture })
    render(<EvidenceTab />)
    fireEvent.click(screen.getByRole('button', { name: '账面市值比行业中性对照' }))
    expect(screen.getByRole('heading', { name: '账面市值比行业中性对照：历史序列' })).toBeTruthy()
    expect(document.querySelector('.fq-ev-detail')?.textContent).toContain('8.04')
  })

  it('列排序把空值放最后，选中因子后可切等权并看验证区', () => {
    mockedUseEvidence.mockReturnValue({ state: 'ok', data: evidenceFixture })
    render(<EvidenceTab />)
    fireEvent.click(screen.getByRole('button', { name: '按RankIC t排序' }))
    const rows = document.querySelectorAll('.fq-ev-table tbody tr')
    expect(rows[rows.length - 1].textContent).toContain('账面市值比')
    fireEvent.click(screen.getByRole('button', { name: '账面市值比' }))
    expect(screen.getByRole('heading', { name: '账面市值比：历史序列' })).toBeTruthy()
    expect(screen.getByText('验证区（并排对照）')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '等权' }))
    expect(screen.getByText('累计净值（等权，起点为 1）')).toBeTruthy()
    const table = screen.getByRole('table')
    expect(within(table).getAllByText(/t≥3|t≥2/).length).toBeGreaterThan(0)
  })
})

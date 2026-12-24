import { fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import { DeskHealthCard, focusText } from './DeskHealthCard'
import type { HealthSnapshot } from './deskTypes'

const snap = (o: Partial<HealthSnapshot> = {}): HealthSnapshot => ({
  version: 1, generatedAt: '2026-12-17T22:30:00.000Z', total: 19, fresh: 8, failed: 0,
  counts: { review: 3, behind: 2, recovery: 4, data: 1, paired: 8, reference: 5, waiting: 4, restricted: 2 },
  focus: [
    { id: 'a/b', name: '甲策略', reason: 'behind', date: '2026-12-16', days: 6, value: -0.0523 },
    { id: 'c', name: '乙策略', reason: 'recovery', date: '2026-12-15', days: 45, value: -0.123 },
    { id: 'd', name: '丙策略', reason: 'due', date: '2026-12-18', days: null, value: null },
    { id: 'e', name: '丁策略', reason: 'data', date: null, days: null, value: null },
  ],
  ...o,
})
const ui = (p: Partial<React.ComponentProps<typeof DeskHealthCard>> = {}) =>
  render(<MemoryRouter><DeskHealthCard snapshot={snap()} failed={false} stale={false} retry={() => {}} {...p} /></MemoryRouter>)
const href = (name: RegExp | string) => screen.getByRole('link', { name }).getAttribute('href')

describe('DeskHealthCard', () => {
  it('独立预警入口和周月报入口，旧包不误报零',()=>{
    const first=ui()
    expect(href(/表现变差 —/)).toContain('?view=alerts')
    expect(href(/周报和月报/)).toContain('?view=recap#health-report')
    first.unmount()
    ui({snapshot:snap({alerts:2}),stale:true})
    expect(href(/上次记录里表现变差 2 个/)).toContain('?view=alerts')
    expect(screen.getByRole('link',{name:/上次记录里表现变差/}).hasAttribute('data-active')).toBe(false)
  })
  it('正常：标题入口、范围、四个重点与次要行链接', () => {
    ui()
    expect(href('策略失效监测')).toBe('/invest/strategy-health')
    expect(screen.getByText(/全部市场 · 2026-12-17 UTC/)).toBeTruthy()
    expect(screen.getByText(/共 19 个策略，8 个有最新成绩/)).toBeTruthy()
    expect(href(/^3该复查了/)).toBe('/invest/strategy-health?view=review')
    expect(href(/^2比对照少赚/)).toBe('/invest/strategy-health?view=behind')
    expect(href(/^4还没涨回/)).toBe('/invest/strategy-health?view=recovery')
    expect(href(/^1数据没对上/)).toBe('/invest/strategy-health?view=data')
    expect(href('有成绩 8')).toBe('/invest/strategy-health?view=paired')
    expect(href('只作参考 5')).toContain('view=reference')
    expect(href('还没成绩 4')).toContain('view=waiting')
    expect(href('先不公布 2')).toContain('view=restricted')
    expect(screen.queryByText(/已判定没用/)).toBeNull()
  })

  it('重点最多三条，手算：落后 5.23 个百分点，回撤 12.30% 与 45 天', () => {
    ui()
    const link = screen.getByRole('link', { name: /甲策略/ })
    expect(link.getAttribute('href')).toBe('/invest/strategy-health?strategy=a%2Fb#health-a%2Fb')
    expect(link.textContent).toContain('比对照少赚 5.23 个百分点，已 6 天，2026-12-16')
    expect(screen.getByRole('link', { name: /乙策略/ }).textContent).toContain('从最高点跌 12.30%，已 45 天，2026-12-15')
    expect(screen.getByRole('link', { name: /丙策略/ }).textContent).toContain('该复查了，2026-12-18')
    expect(screen.queryByText(/丁策略/)).toBeNull()
    expect(focusText({ id: 'x', name: 'x', reason: 'data', date: null, days: null, value: null })).toBe('数据没对上')
  })

  it('无有效正式时落后与回撤未恢复显示破折号', () => {
    ui({ snapshot: snap({ fresh: 0 }) })
    expect(href(/^—比对照少赚/)).toContain('view=behind')
    expect(href(/^—还没涨回/)).toContain('view=recovery')
    expect(href(/^3该复查了/)).toBeTruthy()
  })

  it('仅 failed 非零才强调前推不成立，落后与到期不算', () => {
    ui({ snapshot: snap({ failed: 2 }) })
    expect(screen.getByText('已判定没用 2 个')).toBeTruthy()
  })

  it('缺失：加载中与失败重试，标题入口保留', () => {
    const retry = vi.fn()
    const { unmount } = ui({ snapshot: undefined })
    expect(screen.getByText('加载中…')).toBeTruthy()
    expect(href('策略失效监测')).toBe('/invest/strategy-health')
    unmount()
    ui({ snapshot: undefined, failed: true, retry })
    fireEvent.click(screen.getByRole('button', { name: '重试策略监测' }))
    expect(retry).toHaveBeenCalledOnce()
    expect(href('策略失效监测')).toBeTruthy()
  })

  it('过期：仅供回看，不强调不成立，可重试', () => {
    const retry = vi.fn()
    ui({ snapshot: snap({ failed: 3 }), stale: true, retry })
    expect(screen.getByText(/只能回看，不作当前判断/)).toBeTruthy()
    expect(screen.queryByText(/已判定没用 3/)).toBeNull()
    fireEvent.click(within(screen.getByRole('status')).getByRole('button', { name: '重试策略监测' }))
    expect(retry).toHaveBeenCalledOnce()
  })

  it('小幅回撤不显示成零', () => {
    expect(focusText({ ...snap().focus[1], value: -0.00001 })).toContain('不足 0.01%')
  })

  it('缺少某项计数时显示破折号', () => {
    ui({ snapshot: snap({ counts: { ...snap().counts, paired: null } }) })
    expect(href('有成绩 —')).toContain('view=paired')
  })
})

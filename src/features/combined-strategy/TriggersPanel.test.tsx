import React from 'react'
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { compositeFixture } from '../macro-posture/composite/fixture'
import TriggersPanel from './TriggersPanel'

vi.mock('../macro-posture/composite/load', () => ({
  useCompositePosture: vi.fn(),
  tierDef: vi.fn((file: { tiers: { id: string; equityShare: number }[] }, id: string) => (
    file.tiers.find(t => t.id === id)
  )),
}))

import { useCompositePosture } from '../macro-posture/composite/load'

const mocked = vi.mocked(useCompositePosture)

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe('TriggersPanel', () => {
  it('升降档、均线、最近指标与固定说明', () => {
    mocked.mockReturnValue({ status: 'ready', data: compositeFixture() })
    render(<TriggersPanel />)
    expect(screen.getByTestId('cs-triggers-down').textContent).toContain('月底满足什么条件，股票比例才会降到 70%？')
    expect(screen.getByTestId('cs-triggers-up').textContent).toContain('月底满足什么条件，股票比例才会升到 100%？')
    expect(screen.getByTestId('cs-triggers-tactical').textContent).toContain('本月均线')
    expect(screen.getByTestId('cs-triggers-nearest').textContent).toContain('萨姆规则')
    expect(screen.getByTestId('cs-triggers-note').textContent).toContain('雷达的冷热变化不触发调仓')
  })

  it('放在「什么时候会变」里时，升降档和固定说明一直露着，最近指标收起', () => {
    mocked.mockReturnValue({ status: 'ready', data: compositeFixture() })
    render(<TriggersPanel embedded />)
    const nearest = screen.getByTestId('cs-triggers-nearest') as HTMLDetailsElement
    expect(nearest.open).toBe(false)
    expect(nearest.textContent).toContain('萨姆规则')
    for (const id of ['cs-triggers-down', 'cs-triggers-up', 'cs-triggers-note']) expect(screen.getByTestId(id).closest('details')).toBeNull()
  })

  it('distance 缺失显示暂缺', () => {
    mocked.mockReturnValue({ status: 'error', message: 'x' })
    render(<TriggersPanel />)
    expect(screen.getByTestId('cs-triggers-missing').textContent).toBe('暂缺')
  })
})

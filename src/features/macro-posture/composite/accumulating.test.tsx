import React from 'react'
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import PillarsSection from './PillarsSection'
import MethodNotes from './MethodNotes'
import OuterRing from './OuterRing'
import { compositeFixture } from './fixture'
import type { OuterItem } from './types'

afterEach(cleanup)

const base: OuterItem = {
  id: 'equityBondSpread', name: '股债利差', grade: 'C', category: '估值', status: 'na',
  uncertainty: { kind: '择时力弱', text: '可能多年维持同一方向。' }, promote: '积累历史。', masters: [],
}
const waiting: OuterItem = { ...base, samples: { have: 18, need: 156 }, signal: '样本积累中：约需 156 周才能判断历史位置，现有 18 周。来源正常，不计分。' }

describe('外圈：样本积累中与取数失败分开说', () => {
  it('积累中写进度，不写成失效', () => {
    render(<><OuterRing items={[waiting]} /><MethodNotes data={{ ...compositeFixture(), outer: [waiting], failedSources: [] }} /></>)
    expect(screen.getByText('积累中 18/156 周')).toBeTruthy()
    expect(screen.getByTestId('mp-accumulating').textContent).toContain('股债利差约需 156 周，现有 18 周')
    expect(screen.queryByTestId('mp-failed-sources')).toBeNull()
  })
  it('真失败仍列为失效', () => {
    render(<><OuterRing items={[base]} /><MethodNotes data={{ ...compositeFixture(), outer: [base], failedSources: ['股债利差'] }} /></>)
    expect(screen.getByText('暂无数据', { selector: '.ui-badge' })).toBeTruthy()
    expect(screen.getByTestId('mp-failed-sources').textContent).toContain('股债利差')
    expect(screen.queryByTestId('mp-accumulating')).toBeNull()
  })
})

it('核心消费通胀分别显示所属月和公布日', () => {
  const pillars = compositeFixture().current.pillars
  const pce = pillars[0].components[0]
  pce.id = 'corePce'
  pce.display = '2026 年 11 月，同比 3.4%'
  pce.releasedOn = '2026-12-23'
  render(<PillarsSection pillars={pillars} />)
  expect(screen.getByText(/2026 年 11 月，同比 3.4%，首次公布于 2026-12-23/)).toBeTruthy()
})

import React from 'react'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, expect, it } from 'vitest'
import DevTeamGuide from './DevTeamGuide'
import AiStudio from './AiStudio'
import DevTeamSkillCard from '../components/skills/DevTeamSkillCard'

afterEach(cleanup)

it('完整展示 README 的七节说明、前置条件表格和配置示例', () => {
  const { container } = render(<MemoryRouter><DevTeamGuide /></MemoryRouter>)
  expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
  const document = within(screen.getByRole('article', { name: 'dev-team 完整使用说明' }))
  // 开头说明一块 + README 的七节
  expect(document.getAllByRole('heading', { level: 2 })).toHaveLength(8)
  expect(document.getByRole('heading', { name: '1. 前置条件' })).toBeTruthy()
  expect(document.getByRole('heading', { name: '7. 升级与再打包' })).toBeTruthy()
  expect(document.getByRole('table').textContent).toContain('20+')
  expect(document.getByText(/额度耗尽后的接力/)).toBeTruthy()
  expect(container.querySelector('pre code.language-json')?.textContent).toContain('"paths"')
  expect(container.querySelector('pre code.language-bash')?.textContent).toContain('doctor --models')
})

it('目录指向网页内的实际章节，原文明确作为 Markdown 下载', () => {
  const { container } = render(<MemoryRouter><DevTeamGuide /></MemoryRouter>)
  const links = within(screen.getByRole('navigation', { name: '使用说明目录' })).getAllByRole('link')
  expect(links).toHaveLength(7)
  for (const link of links) expect(container.querySelector(link.getAttribute('href')!)).toBeTruthy()
  expect(screen.getByRole('link', { name: '下载原文（Markdown）' }).getAttribute('download')).toBe('dev-team-README.md')
  expect(screen.getByRole('link', { name: '下载 dev-team ZIP' }).getAttribute('download')).toBe('dev-team.zip')
})

it.each([AiStudio, DevTeamSkillCard])('阅读入口指向网页说明，避免直接打开原始 Markdown（%s）', Component => {
  render(<MemoryRouter><Component /></MemoryRouter>)
  expect(screen.getByRole('link', { name: '使用说明 README' }).getAttribute('href')).toBe('/ai/dev-team')
})

it('第一屏先说结论，章节默认收起、能点开', () => {
  cleanup()
  const { container } = render(<MemoryRouter><DevTeamGuide /></MemoryRouter>)
  expect(container.querySelector('[data-testid="dev-team-card"]')?.textContent).toContain('当队长')
  const folds = [...container.querySelectorAll<HTMLDetailsElement>('details.pf-fold')]
  expect(folds.length).toBeGreaterThan(5)
  expect(folds.filter(f => f.open)).toHaveLength(0)
  const fold = container.querySelector<HTMLDetailsElement>('#dev-team-section-1 > details')!
  fireEvent.click(fold.querySelector('summary')!)
  expect(fold.open).toBe(true)
})

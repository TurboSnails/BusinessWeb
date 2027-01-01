import React from 'react'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import SkillCatalog from './SkillCatalog'

afterEach(cleanup)

function openCommands() {
  render(<MemoryRouter initialEntries={['/ai/ai-skills#ha-commands']}><SkillCatalog /></MemoryRouter>)
  return within(screen.getByRole('region', { name: 'HA 快捷命令' }))
}

it('切换为 Claude，按原命令搜索并复制完整例子', async () => {
  const user = userEvent.setup()
  const commands = openCommands()
  expect(screen.getByRole('link', { name: /下载 HA 通用包/ }).getAttribute('href'))
    .toBe(`${import.meta.env.BASE_URL}ai-skills/ha-skills.zip`)
  expect(commands.getByText('$ha')).toBeTruthy()
  await user.click(commands.getByRole('button', { name: 'Claude Code' }))
  const query = screen.getByRole('searchbox')
  fireEvent.change(query, { target: { value: '无此命令' } })
  expect(screen.getByRole('status').textContent).toContain('没有找到')
  fireEvent.change(query, { target: { value: 'code-review' } })
  const list = screen.getByRole('list', { name: '软件开发 HA 命令示例' })
  expect(within(list).getAllByRole('listitem')).toHaveLength(1)
  expect(within(list).getByText('/ha-review')).toBeTruthy()
  await user.click(within(list).getByRole('button', { name: /复制 ha-review/ }))
  expect(await navigator.clipboard.readText()).toMatch(/^\/ha-review 审查当前改动/)
})

it('两个历史投研名称都能找到同一个入口', () => {
  const commands = openCommands()
  const query = screen.getByRole('searchbox')
  for (const alias of ['stock-research-expert', 'tencent-stock-research-team']) {
    fireEvent.change(query, { target: { value: alias } })
    expect(commands.getAllByRole('listitem')).toHaveLength(1)
    expect(screen.getByText('$ha-stock')).toBeTruthy()
  }
})

it('区分项目命令和通用命令，复制受限时给出可手动选择的文本', async () => {
  const user = userEvent.setup()
  const commands = openCommands()
  expect(commands.getAllByRole('listitem')).toHaveLength(23)
  expect(screen.getAllByText('项目专用')).toHaveLength(3)
  await user.selectOptions(commands.getByRole('combobox', { name: '按任务筛选' }), '项目决策')
  expect(commands.getAllByRole('listitem')).toHaveLength(3)
  const query = screen.getByRole('searchbox')
  await user.type(query, '商机')
  const button = screen.getByRole('button', { name: /复制 ha-business/ })
  const copy = vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValueOnce(new Error('denied'))
  try {
    await user.click(button)
    expect(screen.getByRole('alert').textContent).toContain('手动复制')
    expect((screen.getByRole('textbox') as HTMLTextAreaElement).value).toMatch(/^\$ha-business /)
    await user.type(query, '没有这条命令')
    expect(screen.getByRole('status').textContent).toContain('没有找到')
    expect(screen.queryByRole('alert')).toBeNull()
  } finally { copy.mockRestore() }
})

it('仅命中项目专用命令时不推荐通用包，切回通用命令可直达对应安装步骤', async () => {
  const user = userEvent.setup()
  const commands = openCommands()
  const input = screen.getByRole('searchbox')
  fireEvent.change(input, { target: { value: '市场周报' } })
  expect(commands.getByText(/通用包不包含/)).toBeTruthy()
  expect(commands.queryByRole('link', { name: '安装 HA 通用包' })).toBeNull()
  fireEvent.change(input, { target: { value: '审查代码' } })
  await user.click(commands.getByRole('link', { name: '安装 HA 通用包' }))
  const guide = within(screen.getByRole('region', { name: '下载后怎么用' }))
  expect(guide.getByRole('link', { name: '下载所选 ZIP' }).getAttribute('download')).toBe('ha-skills.zip')
})

it('直接查总入口时展示路由示例和全部快捷命令，避免误中其他英文介绍', () => {
  render(<MemoryRouter><SkillCatalog /></MemoryRouter>)
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: '$ha' } })
  expect(screen.getByRole('button', { name: '复制 ha 总入口示例' })).toBeTruthy()
  expect(screen.queryByRole('article')).toBeNull()
  const section = within(screen.getByRole('region', { name: 'HA 快捷命令' }))
  expect(section.getAllByRole('listitem')).toHaveLength(23)
})

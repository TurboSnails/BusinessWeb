import React from 'react'
import { cleanup, render, screen, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, describe, expect, it } from 'vitest'
import AiLabDirection from './AiLabDirection'
import { openFold } from '../components/PlainFold'
import { INVESTMENT_SKILLS } from '../data/investmentSkills'
import { WRITING_SKILLS } from '../data/writingSkills'

afterEach(cleanup)

const at = (path: string) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes><Route path="/ai/:slug" element={<AiLabDirection />} /></Routes>
    </MemoryRouter>
  )

describe('AiLabDirection', () => {
  it('项目决策按使用顺序列出三件套，可一起下载', () => {
    const { container } = at('/ai/ai-skills')
    const section = within(container.querySelector<HTMLElement>('#decision-skills')!)
    expect(section.getAllByRole('heading', { level: 3 }).map(h => h.textContent))
      .toEqual(['设计原则', '项目目标', '实证研究'])
    for (const id of ['design-principles', 'project-goals', 'empirical-research']) {
      expect(section.getByText(id)).toBeTruthy()
    }
    const link = section.getByRole('link', { name: /下载项目决策三件套/ })
    expect(link.getAttribute('download')).toBe('elemental-agent-skills.zip')
    expect(link.getAttribute('href')).toBe(`${import.meta.env.BASE_URL}ai-skills/elemental-agent-skills.zip`)
    expect(screen.getByRole('link', { name: '项目决策' }).getAttribute('href')).toBe('/ai/ai-skills#decision-skills')
  })

  it('Skills 工具库保留全部分类、下载和实验记录，命令有独立视图', () => {
    const { container, unmount } = at('/ai/ai-skills')
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
    expect(screen.getByRole('heading', { level: 1, name: 'AI Skills 工具库' })).toBeTruthy()
    for (const name of ['开发协作', '投资分析', '视频创作', '小说与写作', '下载后怎么用', '实验日志']) {
      expect(screen.getByRole('heading', { level: 2, name })).toBeTruthy()
    }
    for (const skill of [...INVESTMENT_SKILLS, ...WRITING_SKILLS]) {
      expect(screen.getByRole('link', { name: `下载${skill.name}完整 ZIP` }).getAttribute('href')).toContain(`${skill.id}.zip`)
    }
    expect(screen.getByRole('link', { name: /下载\s*Orca 开发团队/ }).getAttribute('href')).toContain('dev-team.zip')
    expect(screen.getByRole('link', { name: '下载子 Agent 模型路由完整 ZIP' }).getAttribute('href')).toContain('subagent-routing.zip')
    expect(screen.getByRole('link', { name: '下载原始 .skill' }).getAttribute('href')).toContain('chatGPT_video_prompt_builder.skill')
    for (const link of within(screen.getByRole('navigation', { name: 'Skills 分类目录' })).getAllByRole('link')) {
      const hash = (link as HTMLAnchorElement).hash
      if (hash !== '#ha-commands') expect(container.querySelector(hash)).toBeTruthy()
    }
    expect(container.querySelector('a[href="/invest/ai-tools"]')).toBeNull()
    const href = screen.getByRole('link', { name: 'HA 命令' }).getAttribute('href')
    expect(href).toBe('/ai/ai-skills#ha-commands')
    unmount()
    at(href!)
    expect(screen.getByRole('region', { name: 'HA 快捷命令' })).toBeTruthy()
  })

  it('推荐方向：标题、标记、为什么做、返回链接', () => {
    at('/ai/indie-dev')
    expect(screen.getByRole('heading', { level: 1, name: '独立产品开发' })).toBeTruthy()
    expect(screen.getByText('强烈推荐')).toBeTruthy()
    expect(screen.getByLabelText('匹配度 5/5')).toBeTruthy()
    expect(screen.getByRole('heading', { level: 2, name: '为什么做' })).toBeTruthy()
    expect(screen.getByRole('link', { name: /AI实验室/ }).getAttribute('href')).toBe('/ai')
    // 头部一句话理由、状态和每周投入
    const head = screen.getByRole('heading', { level: 1 }).closest('header') as HTMLElement
    expect(within(head).getByText('程序员本行，第一个产品从书里长出来')).toBeTruthy()
    expect(within(head).getByText('进行中')).toBeTruthy()
    expect(within(head).getByText('每周 4 小时')).toBeTruthy()
  })

  it('Skills 工具库目录的「实验记录」跳到实验日志', () => {
    const { container } = at('/ai/ai-skills')
    const target = container.querySelector('#skill-experiment') as HTMLElement
    expect(within(target).getByRole('heading', { level: 2, name: '实验日志' })).toBeTruthy()
  })

  it('有日志的方向显示日志', () => {
    at('/ai/indie-dev')
    expect(screen.getByRole('heading', { level: 2, name: '实验日志' })).toBeTruthy()
    expect(screen.getByText('2026-10-04')).toBeTruthy()
  })

  it('免费工具方向提供 Suno 扩展下载', () => {
    at('/ai/free-tools')
    const link = screen.getByRole('link', { name: '下载 Suno 音乐下载器完整 ZIP' })
    expect(link.getAttribute('href')).toContain('downloads/suno-music-downloader.zip')
    expect(link.getAttribute('download')).toBe('suno-music-downloader.zip')
    expect(screen.getByText('2026-12-13')).toBeTruthy()
  })

  it('无日志的方向显示“还没开始”', () => {
    at('/ai/blog')
    expect(screen.getByText('还没开始。开始后会在这里公开记录。')).toBeTruthy()
  })

  it('无货源电商展示 30 天边界、完整实施方案与可下载记账模板', () => {
    const { container } = at('/ai/dropshipping')
    expect(screen.getByRole('heading', { level: 2, name: '实验边界' })).toBeTruthy()
    expect(screen.getByText('30 天；累计投入不超过 30 小时')).toBeTruthy()
    expect(screen.getByText(/首轮建议 ¥2000/)).toBeTruthy()
    expect(screen.getByText(/触及损失或工时上限、平台准入不明确/)).toBeTruthy()
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
    const article = within(screen.getByRole('article', { name: '无货源电商说明与实施建议' }))
    expect(article.getAllByRole('heading', { level: 2 })).toHaveLength(11)
    expect(article.getByRole('heading', { name: '6. 30 天实施：每周都有交付物' })).toBeTruthy()
    expect(article.getByRole('heading', { name: '8. 继续、调整或停止：在投入前写好条件' })).toBeTruthy()
    expect(article.getByRole('link', { name: 'eBay 代发政策' }).getAttribute('href')).toContain('ebay.com/help/')
    expect(article.getByText('所有订单')).toBeTruthy()
    const links = within(screen.getByRole('navigation', { name: '无货源电商实施目录' })).getAllByRole('link')
    expect(links).toHaveLength(12)
    for (const link of links) expect(container.querySelector(link.getAttribute('href')!)).toBeTruthy()
    expect(screen.getByRole('link', { name: '下载订单记账模板' }).getAttribute('download')).toBe('无货源电商-订单记账模板.csv')
    expect(screen.getByRole('link', { name: '下载完整方案' }).getAttribute('download')).toBe('无货源电商-30天实施方案.md')
    expect(screen.getByText('还没开始。开始后会在这里公开记录。')).toBeTruthy()
  })

  it('无货源电商先给结论，细节收起、点得开', () => {
    const { container } = at('/ai/dropshipping')
    expect(within(screen.getByTestId('dropshipping-card')).getByRole('heading', { name: '还没开始：先花小钱试 30 天，再决定做不做' })).toBeTruthy()
    for (const details of container.querySelectorAll<HTMLDetailsElement>('details.pf-fold')) expect(details.open).toBe(false)
    openFold('dropshipping-section-1')
    expect(container.querySelector<HTMLDetailsElement>('#dropshipping-section-1 > details')!.open).toBe(true)
  })

  it('技能页首先展示查找和下载，安装说明与日志按需打开', () => {
    const { container } = at('/ai/ai-skills')
    expect(screen.getByRole('searchbox')).toBeTruthy()
    expect(screen.queryByText('强烈推荐')).toBeNull()
    expect(screen.getByRole('link', { name: '安装指南' }).getAttribute('href')).toBe('#skill-install')
    for (const details of container.querySelectorAll<HTMLDetailsElement>('details.pf-fold')) expect(details.open).toBe(false)
    openFold('skill-install')
    expect(container.querySelector<HTMLDetailsElement>('#skill-install > details')!.open).toBe(true)
  })

  it('其他方向不加收起块', () => {
    const { container } = at('/ai/mini-program')
    expect(container.querySelector('.pf-fold, .plain-card')).toBeNull()
  })

  it('不推荐方向：为什么不做，无日志块、无实验边界', () => {
    at('/ai/paid-signals')
    expect(screen.getByRole('heading', { level: 2, name: '为什么不做' })).toBeTruthy()
    expect(screen.queryByRole('heading', { level: 2, name: '实验日志' })).toBeNull()
    expect(screen.queryByRole('heading', { level: 2, name: '实验边界' })).toBeNull()
    expect(screen.queryByText(/还没开始/)).toBeNull()
  })

  it('未知 slug 显示 404', () => {
    at('/ai/nope')
    expect(screen.getByRole('heading', { level: 1, name: '这一页走丢了' })).toBeTruthy()
  })
})

import React from 'react'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { compareSpecs, parseCompare } from './compare'
import StrategySpecView, { CHAPTER_PLAIN, groupSections } from './StrategySpecView'
import { STRATEGY_SPECS } from './all'
import type { StrategySpec } from './types'

afterEach(cleanup)

const base = STRATEGY_SPECS[0]
/** 测试用的假想新版本：改一章、加一章、删一章 */
const next: StrategySpec = {
  ...base,
  version: '9.9.0',
  date: '2027-01-01',
  changes: ['测试：改执行节奏'],
  sections: [
    ...base.sections.filter(s => s.id !== 'limits').map(s => s.id === 'execution'
      ? { ...s, blocks: [{ type: 'p' as const, text: '分两笔调仓。' }] }
      : s),
    { id: 'new-one', title: '新增一章', blocks: [{ type: 'p', text: '新内容' }] },
  ],
}
const specs: StrategySpec[] = [next, { ...base, status: 'archived' }]

function LocationProbe() {
  const { search, hash } = useLocation()
  return <span hidden data-testid="spec-location">{search}{hash}</span>
}

function renderAt(url: string, list: StrategySpec[] = STRATEGY_SPECS) {
  return render(
    <MemoryRouter initialEntries={[url]}>
      <StrategySpecView specs={list} />
      <LocationProbe />
    </MemoryRouter>,
  )
}

describe('compareSpecs / parseCompare', () => {
  it('按章节 id 对齐，标出相同、有变化、新增、删除', () => {
    const diffs = compareSpecs(base, next)
    const status = Object.fromEntries(diffs.map(d => [d.id, d.status]))
    expect(status.execution).toBe('changed')
    expect(status.overview).toBe('same')
    expect(status['new-one']).toBe('added')
    expect(status.limits).toBe('removed')
    expect(diffs.at(-1)?.id).toBe('limits')
  })

  it('解析 a..b，容忍 v 前缀，格式不对返回 null', () => {
    expect(parseCompare('v1.0.0..1.1.0')).toEqual(['1.0.0', '1.1.0'])
    expect(parseCompare('1.0.0')).toBeNull()
    expect(parseCompare(null)).toBeNull()
  })
})

describe('StrategySpecView', () => {
  it('默认显示现行版本：版本号、组成部件、目录与全部章节；只有一个版本时提示以后可对比', () => {
    renderAt('/invest/strategy/spec', [base])
    expect(screen.getByTestId('ss-cover').textContent).toContain(`v${base.version}`)
    expect(screen.getByTestId('ss-meta').textContent).toContain('宏观攻守 v2.2')
    expect(screen.getByTestId('ss-toc').querySelectorAll('li')).toHaveLength(base.sections.length)
    for (const section of base.sections) {
      expect(screen.getByRole('heading', { level: 2, name: section.title })).toBeTruthy()
    }
    expect(screen.getByTestId('ss-compare-hint').textContent).toContain('只有一个版本')
  })

  it('有两个版本时可以对比：显示差异章节与改动说明，相同章节默认收起', () => {
    renderAt('/invest/strategy/spec', specs)
    fireEvent.click(screen.getByTestId('ss-compare-start'))
    expect(screen.getByTestId('ss-compare-summary').textContent).toBe(`v${base.version} → v9.9.0：${base.sections.length + 1} 章里有 3 章不同。`)
    const changed = document.querySelector('.ss-diff[data-status="changed"]') as HTMLDetailsElement
    expect(changed.open).toBe(true)
    expect(changed.textContent).toContain('分两笔调仓。')
    const same = document.querySelector('.ss-diff[data-status="same"]') as HTMLDetailsElement
    expect(same.open).toBe(false)
    expect(screen.getByText('测试：改执行节奏')).toBeTruthy()
  })

  it('网址指定已归档版本时显示归档提示；指定不存在的版本时退回现行版本并提示', () => {
    renderAt(`/invest/strategy/spec?v=${base.version}`, specs)
    expect(screen.getByTestId('ss-archived').textContent).toContain('现行版本是')
    cleanup()
    renderAt('/invest/strategy/spec?v=3.0.0', specs)
    expect(screen.getByTestId('ss-missing').textContent).toContain('v9.9.0')
    expect(screen.getByTestId('ss-cover').textContent).toContain('v9.9.0')
  })

  it('真实版本：v1.0.1 可与已归档的 v1.0.0 逐章对比', () => {
    renderAt('/invest/strategy/spec?compare=1.0.0..1.0.1')
    expect(screen.getByTestId('ss-compare-summary').textContent).toMatch(/^v1\.0\.0 → v1\.0\.1：\d+ 章里有 \d+ 章不同。$/)
    const changed = [...document.querySelectorAll('.ss-diff[data-status="changed"]')].map(node => node.querySelector('.ss-diff__title')?.textContent)
    expect(changed).toEqual(expect.arrayContaining(['五、熔断：极端情况下封顶', '十一、执行', '十二、短线预警与置信度（不改变仓位）']))
    expect(document.querySelectorAll('.ss-diff[data-status="added"], .ss-diff[data-status="removed"]')).toHaveLength(0)
  })

  it('真实版本：v1.0.2 相对 v1.0.1 只有加了检验的章节有变化', () => {
    renderAt('/invest/strategy/spec?compare=1.0.1..1.0.2')
    expect(screen.getByTestId('ss-compare-summary').textContent).toMatch(/^v1\.0\.1 → v1\.0\.2：/)
    const changed = [...document.querySelectorAll('.ss-diff[data-status="changed"]')].map(node => node.querySelector('.ss-diff__title')?.textContent)
    expect(changed).toEqual(['一、概要', '十三、回测证据', '十五、已知局限'])
  })

  it('真实版本：v1.0.4 相对 v1.0.3 只有第十四章有变化', () => {
    renderAt('/invest/strategy/spec?compare=1.0.3..1.0.4')
    expect(screen.getByTestId('ss-compare-summary').textContent).toMatch(/^v1\.0\.3 → v1\.0\.4：16 章里有 1 章不同。$/)
    const changed = [...document.querySelectorAll('.ss-diff[data-status="changed"]')].map(node => node.querySelector('.ss-diff__title')?.textContent)
    expect(changed).toEqual(['十四、对照方案与已检验但未采用的改动'])
  })

  it('真实版本：v1.0.5 相对 v1.0.4 是概要、执行、回测证据和已知局限四章', () => {
    renderAt('/invest/strategy/spec?compare=1.0.4..1.0.5')
    expect(screen.getByTestId('ss-compare-summary').textContent).toMatch(/^v1\.0\.4 → v1\.0\.5：16 章里有 4 章不同。$/)
    const changed = [...document.querySelectorAll('.ss-diff[data-status="changed"]')].map(node => node.querySelector('.ss-diff__title')?.textContent)
    expect(changed).toEqual(['一、概要', '十一、执行', '十三、回测证据', '十五、已知局限'])
  })

  it('真实版本：v1.0.6 相对 v1.0.5 是数据口径、执行和回测证据三章', () => {
    renderAt('/invest/strategy/spec?compare=1.0.5..1.0.6')
    expect(screen.getByTestId('ss-compare-summary').textContent).toMatch(/^v1\.0\.5 → v1\.0\.6：16 章里有 3 章不同。$/)
    const changed = [...document.querySelectorAll('.ss-diff[data-status="changed"]')].map(node => node.querySelector('.ss-diff__title')?.textContent)
    expect(changed).toEqual(['八、数据口径与可得时点', '十一、执行', '十三、回测证据'])
  })

  it('真实版本：v1.0.7 相对 v1.0.6 是概要、回测证据、对照方案和已知局限四章', () => {
    renderAt('/invest/strategy/spec?compare=1.0.6..1.0.7')
    expect(screen.getByTestId('ss-compare-summary').textContent).toMatch(/^v1\.0\.6 → v1\.0\.7：16 章里有 4 章不同。$/)
    const changed = [...document.querySelectorAll('.ss-diff[data-status="changed"]')].map(node => node.querySelector('.ss-diff__title')?.textContent)
    expect(changed).toEqual(['一、概要', '十三、回测证据', '十四、对照方案与已检验但未采用的改动', '十五、已知局限'])
  })

  it('真实版本：v1.2.8 相对 v1.2.7 是执行、对照方案和已知局限三章', () => {
    renderAt('/invest/strategy/spec?compare=1.2.7..1.2.8')
    expect(screen.getByTestId('ss-compare-summary').textContent).toMatch(/^v1\.2\.7 → v1\.2\.8：16 章里有 3 章不同。$/)
    const changed = [...document.querySelectorAll('.ss-diff[data-status="changed"]')].map(node => node.querySelector('.ss-diff__title')?.textContent)
    expect(changed).toEqual(['十一、执行', '十四、对照方案与已检验但未采用的改动', '十五、已知局限'])
  })

  it('真实版本：现行 v1.3.4（不设上限、三地股票合计改为读数），对比 v1.3.3 改第一、二、十、十五章', () => {
    renderAt('/invest/strategy/spec')
    expect(screen.getByTestId('ss-cover').textContent).toContain('v1.3.4')
    fireEvent.click(screen.getByTestId('ss-compare-start'))
    expect(screen.getByTestId('ss-compare-summary').textContent).toMatch(/^v1\.3\.3 → v1\.3\.4：17 章里有 4 章不同。$/)
    const changed = [...document.querySelectorAll('.ss-diff[data-status="changed"]')].map(node => node.querySelector('.ss-diff__title')?.textContent)
    expect(changed).toEqual(['一、概要', '二、适用范围与前提', '十、九种状态与做法', '十五、已知局限'])
  })

  it('真实版本：v1.3.3（回撤主口径、唯一仓位结论、数据日期），对比 v1.3.2 改第一、八、十二、十三、十五章', () => {
    renderAt('/invest/strategy/spec?compare=1.3.2..1.3.3')
    expect(screen.getByTestId('ss-compare-summary').textContent).toMatch(/^v1\.3\.2 → v1\.3\.3：17 章里有 5 章不同。$/)
    const changed = [...document.querySelectorAll('.ss-diff[data-status="changed"]')].map(node => node.querySelector('.ss-diff__title')?.textContent)
    expect(changed).toEqual(['一、概要', '八、数据口径与可得时点', '十二、短线预警与置信度（不改变仓位）', '十三、回测证据', '十五、已知局限'])
  })

  it('真实版本：v1.3.2（上限 70%、全组合 35% 检查线），对比 v1.3.1 改第二、十、十五章', () => {
    renderAt('/invest/strategy/spec?compare=1.3.1..1.3.2')
    expect(screen.getByTestId('ss-compare-summary').textContent).toMatch(/^v1\.3\.1 → v1\.3\.2：17 章里有 3 章不同。$/)
    const changed = [...document.querySelectorAll('.ss-diff[data-status="changed"]')].map(node => node.querySelector('.ss-diff__title')?.textContent)
    expect(changed).toEqual(['二、适用范围与前提', '十、九种状态与做法', '十五、已知局限'])
  })

  it('真实版本：v1.3.1（不借钱）对比 v1.3.0 只改第二章与第十七章', () => {
    renderAt('/invest/strategy/spec?compare=1.3.0..1.3.1')
    expect(screen.getByTestId('ss-compare-summary').textContent).toMatch(/^v1\.3\.0 → v1\.3\.1：17 章里有 2 章不同。$/)
    const changed = [...document.querySelectorAll('.ss-diff[data-status="changed"]')].map(node => node.querySelector('.ss-diff__title')?.textContent)
    expect(changed).toHaveLength(2)
    expect(changed[1]).toContain('不采用')
  })

  it('真实版本：v1.3.0 相对 v1.2.8 只新增「按收益目标的配置」一章，其余不变', () => {
    renderAt('/invest/strategy/spec?compare=1.2.8..1.3.0')
    expect(screen.getByTestId('ss-compare-summary').textContent).toMatch(/^v1\.2\.8 → v1\.3\.0：17 章里有 1 章不同。$/)
    const changed = [...document.querySelectorAll('.ss-diff[data-status="changed"]')]
    expect(changed).toHaveLength(0)
    const added = [...document.querySelectorAll('.ss-diff[data-status="added"]')].map(node => node.querySelector('.ss-diff__title')?.textContent)
    expect(added).toEqual(['十七、按收益目标的配置（美股 × 1.3）'])
  })
})

describe('StrategySpecView 按需加载（不传 specs，与页面相同）', () => {
  const renderLazy = (url: string) => render(
    <MemoryRouter initialEntries={[url]}>
      <StrategySpecView />
    </MemoryRouter>,
  )

  it('默认直接显示现行版本，不等待加载；选择器列出全部版本', () => {
    renderLazy('/invest/strategy/spec')
    expect(screen.queryByTestId('ss-loading')).toBeNull()
    expect(screen.getByTestId('ss-cover').textContent).toContain(`v${base.version}`)
    expect(screen.getByTestId('ss-version-select').querySelectorAll('option')).toHaveLength(STRATEGY_SPECS.length)
  })

  it('网址指定已归档版本：先提示载入，加载后显示该版本与归档提示', async () => {
    renderLazy('/invest/strategy/spec?v=1.0.0')
    expect(screen.getByTestId('ss-loading')).toBeTruthy()
    expect((await screen.findByTestId('ss-archived')).textContent).toContain(`现行版本是`)
    expect(screen.getByTestId('ss-cover').textContent).toContain('v1.0.0')
  })

  it('对比最近两个版本：加载上一版后逐章对比', async () => {
    renderLazy('/invest/strategy/spec')
    fireEvent.click(screen.getByTestId('ss-compare-start'))
    const [prev, cur] = [STRATEGY_SPECS[1].version, STRATEGY_SPECS[0].version]
    expect((await screen.findByTestId('ss-compare-summary')).textContent).toMatch(new RegExp(`^v${prev.replace(/\./g, '\\.')} → v${cur.replace(/\./g, '\\.')}：`))
  })

  it('不存在的版本：不加载，直接退回现行版本并提示', () => {
    renderLazy('/invest/strategy/spec?v=3.0.0')
    expect(screen.queryByTestId('ss-loading')).toBeNull()
    expect(screen.getByTestId('ss-missing').textContent).toContain(`v${base.version}`)
  })
})

describe('目录分组', () => {
  it('所有版本的章节都进某一组、不重不漏；组名按章节含义', () => {
    for (const spec of STRATEGY_SPECS) {
      const groups = groupSections(spec.sections)
      expect(groups.flatMap(g => g.sections.map(x => x.id)).sort()).toEqual(spec.sections.map(x => x.id).sort())
      expect(groups.map(g => g.label)).toEqual(['适用与配置', '信号与执行', '历史检验与局限', '版本与附录'])
    }
    const current = groupSections(base.sections)
    expect(current[0].sections.map(x => x.id)).toEqual(['overview', 'scope', 'tiers'])
    expect(current[3].sections.map(x => x.id)).toEqual(['versioning'])
  })

  it('侧栏目录按组显示，链接数不变；没登记的章落到最后一组', () => {
    renderAt('/invest/strategy/spec', [base])
    const toc = screen.getByTestId('ss-toc')
    expect(within(toc).getAllByRole('group').map(g => g.getAttribute('aria-label'))).toEqual(['适用与配置', '信号与执行', '历史检验与局限', '版本与附录'])
    expect(groupSections([{ id: 'zzz', title: '新章', blocks: [] }])[0].label).toBe('版本与附录')
  })
})

describe('StrategySpecView 目录与手机首屏', () => {
  /** 按给定顶边模拟各章位置（jsdom 无布局） */
  function placeSections(tops: (index: number) => number): void {
    base.sections.forEach((section, i) => {
      const el = document.getElementById(`ss-${section.id}`)!
      el.getBoundingClientRect = () => ({ top: tops(i), bottom: tops(i) + 400, left: 0, right: 0, width: 0, height: 400, x: 0, y: tops(i), toJSON: () => ({}) }) as DOMRect
    })
  }

  it('侧栏目录列出全部章节，滚动后高亮当前章，浮动目录按钮显示同一章', () => {
    // 同步执行帧回调并返回 0：下一次滚动不会被当成「已有待执行的帧」而跳过
    const raf = vi.spyOn(window, 'requestAnimationFrame').mockImplementation(cb => { cb(0); return 0 })
    renderAt('/invest/strategy/spec', [base])
    const toc = screen.getByTestId('ss-toc')
    const links = within(toc).getAllByRole('link')
    expect(links).toHaveLength(base.sections.length)
    // 还没有任何一章越过基准线：高亮第一章
    placeSections(i => 600 + i * 400)
    act(() => { window.dispatchEvent(new Event('scroll')) })
    expect(links[0].getAttribute('aria-current')).toBe('location')

    // 第三章顶边越过基准线（scroll-margin 0 + 容差 24），第四章还在下方
    placeSections(i => (i < 3 ? -1000 + i * 400 : 600 + i * 400))
    act(() => { window.dispatchEvent(new Event('scroll')) })
    const third = base.sections[2]
    expect(within(toc).getByRole('link', { name: third.title }).getAttribute('aria-current')).toBe('location')
    expect(toc.querySelectorAll('[aria-current="location"]')).toHaveLength(1)
    expect(screen.getByTestId('ss-toc-fab').textContent).toContain(third.title)
    expect(screen.getByTestId('ss-toc-fab').getAttribute('aria-label')).toBe(`目录，当前：${third.title}`)
    raf.mockRestore()
  })

  it('手机目录弹层：打开后聚焦当前章，Esc 关闭并把焦点还给按钮，点遮罩也能关闭', () => {
    const raf = vi.spyOn(window, 'requestAnimationFrame').mockImplementation(cb => { cb(0); return 0 })
    renderAt('/invest/strategy/spec', [base])
    placeSections(i => (i < 2 ? -1000 + i * 400 : 600 + i * 400))
    act(() => { window.dispatchEvent(new Event('scroll')) })
    raf.mockRestore()
    const fab = screen.getByTestId('ss-toc-fab')
    expect(fab.getAttribute('aria-expanded')).toBe('false')
    fab.focus()
    fireEvent.click(fab)
    const dialog = screen.getByRole('dialog', { name: '目录' })
    expect(fab.getAttribute('aria-expanded')).toBe('true')
    expect(within(dialog).getAllByRole('link')).toHaveLength(base.sections.length)
    const current = within(dialog).getByRole('link', { name: base.sections[1].title })
    expect(current.getAttribute('aria-current')).toBe('location')
    expect(document.activeElement).toBe(current)

    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(fab)

    fireEvent.click(fab)
    fireEvent.mouseDown(document.querySelector('.ui-dialog-overlay')!)
    expect(screen.queryByRole('dialog')).toBeNull()

    fireEvent.click(fab)
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '关闭' }))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('手机目录弹层：点章节后关闭、跳到该章并把焦点移到章标题', () => {
    renderAt('/invest/strategy/spec', [base])
    fireEvent.click(screen.getByTestId('ss-toc-fab'))
    const target = base.sections[4]
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('link', { name: target.title }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByTestId('spec-location').textContent).toBe(`#ss-${target.id}`)
    expect(document.activeElement).toBe(screen.getByRole('heading', { level: 2, name: target.title }))
  })

  it('手机首屏版本行：默认收起，显示版本与日期；点开后展开版本选择与改动说明', () => {
    renderAt('/invest/strategy/spec', specs)
    const toggle = screen.getByTestId('ss-head-toggle')
    expect(toggle.textContent).toContain('v9.9.0 现行')
    expect(toggle.textContent).toContain('2027-01-01')
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    for (const id of toggle.getAttribute('aria-controls')!.split(' ')) expect(document.getElementById(id)).toBeTruthy()
    const body = document.querySelector('.ss-body')!
    expect(body.classList.contains('is-head-open')).toBe(false)
    // 版本选择与改动说明都在受控区域内（收起由样式隐藏）
    expect(document.getElementById('ss-head-picker')!.contains(screen.getByTestId('ss-version-select'))).toBe(true)
    expect(document.getElementById('ss-cover-details')!.textContent).toContain('测试：改执行节奏')

    fireEvent.click(toggle)
    expect(toggle.getAttribute('aria-expanded')).toBe('true')
    expect(body.classList.contains('is-head-open')).toBe(true)
    expect(toggle.textContent).toContain('收起')
  })

  it('对比时不显示版本行与目录按钮，版本选择照常可用', () => {
    renderAt(`/invest/strategy/spec?compare=${base.version}..9.9.0`, specs)
    expect(screen.getByTestId('ss-compare-summary')).toBeTruthy()
    expect(screen.queryByTestId('ss-head-toggle')).toBeNull()
    expect(screen.queryByTestId('ss-toc-fab')).toBeNull()
    expect(screen.getByTestId('ss-version-select')).toBeTruthy()
  })
})

describe('说明书速查与检索', () => {
  it('速查读取当前所选版本的表格，不套用现行版的值', () => {
    const custom = structuredClone(base)
    const table = custom.sections.find(s => s.id === 'tiers')?.blocks.find(b => b.type === 'table')
    if (table?.type !== 'table') throw new Error('缺少档位表')
    table.rows[0][2] = '92%'
    renderAt('/invest/strategy/spec', [custom])
    const button = within(screen.getByRole('group', { name: '五档仓位速查' })).getByRole('button', { name: /进攻 92%/ })
    fireEvent.click(button)
    expect(screen.getByRole('status').textContent).toContain(table.rows[0][1])
    fireEvent.click(button)
    expect(button.getAttribute('aria-expanded')).toBe('false')
  })

  it('搜索列表、表格和研究编号，跳转后保留版本参数', () => {
    renderAt('/invest/strategy/spec?v=' + base.version)
    const input = screen.getByRole('searchbox')
    for (const text of ['l-035', 'R ≥ 0.50', '数据过期']) {
      fireEvent.change(input, { target: { value: text } })
      const result = within(screen.getByRole('search')).getAllByRole('link')[0]
      const target = new URL(result.getAttribute('href')!, 'https://example.com').hash
      expect(document.getElementById(target.slice(1))?.textContent?.toLowerCase()).toContain(text.toLowerCase())
      fireEvent.click(result)
      expect(screen.getByTestId('spec-location').textContent).toBe('?v=' + base.version + target)
    }
    fireEvent.change(input, { target: { value: 'no-such-rule' } })
    expect(screen.getByRole('status').textContent).toContain('没有匹配')
    fireEvent.click(screen.getByRole('button', { name: '清空搜索' }))
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('现行版每章先给一句大白话、默认收起；链接到这一章或里面某一条时自动展开', () => {
    renderAt('/invest/strategy/spec')
    expect(Object.keys(CHAPTER_PLAIN).sort()).toEqual(base.sections.map(s => s.id).sort())
    for (const section of base.sections) {
      const fold = document.querySelector<HTMLDetailsElement>(`#ss-${section.id} > details`)!
      expect(fold.open, section.id).toBe(false)
      expect(fold.querySelector('summary')!.textContent).toBe(CHAPTER_PLAIN[section.id])
    }
    cleanup()
    renderAt('/invest/strategy/spec#ss-breakers')
    expect(document.querySelector<HTMLDetailsElement>('#ss-breakers details')!.open).toBe(true)
    cleanup()
    renderAt('/invest/strategy/spec#ss-evidence-1')
    expect(document.querySelector<HTMLDetailsElement>('#ss-evidence details')!.open).toBe(true)
    expect(document.querySelector<HTMLDetailsElement>('#ss-alternatives details')!.open).toBe(false)
  })

  it('归档版不套用现行版的一句话，只收起查证用的长章节', () => {
    renderAt('/invest/strategy/spec?v=1.0.5')
    expect(screen.getByTestId('ss-archived')).toBeTruthy()
    expect(document.querySelector('.ss-chapter')).toBeNull()
    expect(document.querySelector('#ss-tiers details')).toBeNull()
  })

  it('归档版与现行版对比，按需隐藏相同章节', () => {
    renderAt('/invest/strategy/spec?v=1.0.0')
    fireEvent.click(screen.getByRole('button', { name: '与现行版本对比' }))
    expect(screen.getByTestId('ss-compare-summary').textContent).toContain('v1.0.0 → v' + base.version)
    const toggle = screen.getByRole('button', { name: '只看不同章节' })
    fireEvent.click(toggle)
    expect(document.querySelector('.ss-diff--same')).toBeNull()
    expect(document.querySelector('.ss-diff__mark')).toBeTruthy()
    fireEvent.click(toggle)
    expect(document.querySelector('.ss-diff--same')).toBeTruthy()
  })
})

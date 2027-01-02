import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import moodUi from '../../docs/research/mood-composite-2026-12-23/ui.json'
import ui from '../../docs/research/short-term-theme-2026-12-23/ui.json'
import reading from '../../public/data/short-term-theme.json'
import MoodScore, { itemValue } from '../features/short-term-theme/MoodScore'
import { asMoodVerdict, asReading, asUiData, SCAN_IDS, SCANS, STRATEGIES } from '../features/short-term-theme/model'
import ShortTermTheme, { Conclusions, plainConclusion, plainRows, Scan, Today } from './ShortTermTheme'
import { resetDataJsonCache } from '../utils/dataJson'

describe('短线策略页', () => {
  it('顶部大白话跟着结果变：没结果写还在算，有通过的写几种能用，仓库里的结果是一种都没通过', () => {
    expect(plainRows(null, null, undefined).map(r => r.word)).toEqual(['读取中', '还在算', '还在算'])
    const data = asUiData(ui)!, r = asReading(reading)!
    const words = plainRows(data, null, r.composite).map(x => x.word)
    expect(words[0]).toBe(`${r.composite!.score.toFixed(0)} 分，${r.composite!.stage}（满分 100）`)
    expect(words[1]).toBe('一种都没通过')
    const one = { ...data, strategies: data.strategies.map((s, i) => i ? s : { ...s, verdict: '通过' as const }) }
    expect(plainRows(one, null, undefined)[1]!.word).toBe('1 种能用')
  })

  it('结果没出时七张卡都是待算，不出现任何收益数字', () => {
    const { container } = render(<Conclusions ui={null} />)
    expect(screen.getAllByText('待算')).toHaveLength(STRATEGIES.length)
    expect(container.querySelector('table')).toBeNull()
  })

  it('ui.json 里格式不对的打法仍显示待算', () => {
    const row = { zone: '探索', n: 100, mean: 1.2, control: 0.2, diff: 1, t: -0.5 }
    const ui = asUiData({ strategies: [{ id: 'S1', verdict: '探索结果', rows: [row] }, { id: 'S2', verdict: '坏的', rows: [{ zone: '探索', n: '1' }] }] })
    render(<Conclusions ui={ui} />)
    expect(screen.getByRole('region', { name: '冰点买上上个龙头回测结果' }).textContent).toContain('+1.00%')
    expect(screen.getAllByText('待算')).toHaveLength(STRATEGIES.length - 1)
  })

  it('仓库里的结论七条齐全，每条都有探索和验证两行', () => {
    const data = asUiData(ui)!
    expect(data.strategies.map(s => s.id)).toEqual(STRATEGIES.map(s => s.id))
    for (const s of data.strategies) expect(s.rows.map(r => r.zone)).toEqual(['探索', '验证'])
    render(<Conclusions ui={data} />)
    expect(screen.queryByText('待算')).toBeNull()
    expect(screen.getByText(data.answers[0].q)).toBeTruthy()
  })

  it('第二批三条：没结果时都是待算；有结果时按「跟谁比」分行', () => {
    const { rerender } = render(<Scan ui={null} />)
    expect(screen.getAllByText('待算')).toHaveLength(SCANS.length)
    const row = { zone: '同类股票', n: 10, mean: 0.1, control: null, diff: 0.1, t: 1 }
    rerender(<Scan ui={asUiData({ strategies: SCAN_IDS.map(id => ({ id, verdict: '不通过', rows: [row] })) }, SCAN_IDS)} />)
    expect(screen.queryByText('待算')).toBeNull()
    expect(screen.getByRole('region', { name: '跌的时候想买，等第二天开盘回测结果' }).textContent).toContain('便宜了')
  })

  it('仓库里的读数能解析，页面写明实际用了多少天', () => {
    const r = asReading(reading)
    expect(r).not.toBeNull()
    render(<Today r={r!} />)
    expect(screen.getByRole('note').textContent).toContain(`实际用了 ${r!.mood.itemDays} 天`)
    expect(screen.getByRole('note').textContent).toContain(`历史不够 ${r!.coverage.fullWindow} 天`)
  })

  it('旧记录不冒充当日观测，无样本时显示评分沿用日期', () => {
    const r = asReading(reading)!
    const { prevLimitUpCount, prevLimitUpSourceDate, ...legacy } = r.mood
    const { rerender } = render(<Today r={{ ...r, mood: { ...legacy, prevLimitUpToday: 1.25 } }} />)
    expect(screen.getByText(/旧记录未注明样本日期/)).toBeTruthy()
    expect(screen.queryByText('昨日涨停股今天')).toBeNull()
    const gap = { ...r.mood, prevLimitUpToday: null, prevLimitUpCount: 0, prevLimitUpSourceDate: '2026-12-28' }
    rerender(<Today r={{ ...r, asOf: '2026-12-30', mood: gap }} />)
    expect(screen.getByText(/无有效样本.*沿用 2026-12-28/)).toBeTruthy()
    expect(screen.queryByText('+1.25%')).toBeNull()
  })

  it('情绪分：九项齐全，写明比了几天，结论写不预测明天，不出现仓位建议', () => {
    const r = asReading(reading)!, v = asMoodVerdict(moodUi)!
    const { container } = render(<MoodScore r={r} verdict={v} />)
    expect(screen.getByRole('region', { name: '情绪分每一项' }).querySelectorAll('tbody tr')).toHaveLength(9)
    expect(v.stages.map(s => s.name)).toEqual(['低迷', '修复', '活跃', '退潮'])
    expect(v.stages.map(s => s.name)).toContain(r.composite!.stage)
    expect(container.textContent).toContain('不预测明天')
    expect(container.textContent).toContain(`前五名单只有 ${r.composite!.items.find(x => x.key === 'amt5')!.days} 天`)
    expect(container.textContent).not.toMatch(/建议(买|卖|仓)/)
  })

  it('成交额或名单晚到时，写明分数是哪一天的；算不出时不放分数', () => {
    const r = asReading(reading)!
    const { rerender, container } = render(<MoodScore r={{ ...r, asOf: '2099-01-01' }} verdict={null} />)
    expect(container.textContent).toContain('2099-01-01 的成交额或前五名单还没到齐')
    rerender(<MoodScore r={{ ...r, composite: null }} verdict={null} />)
    expect(container.textContent).toBe('读数的天数还不够，算不出情绪分。')
    expect([itemValue('amtChg', -0.1117), itemValue('top', 4), itemValue('zt', 0.00584), itemValue('amt5', -6.45), itemValue('dt', null)]).toEqual(['−11.2%', '4 板', '0.58%', '−6.45%', '—'])
  })
})

describe('短线策略页：收起后的结论', () => {
  afterEach(() => { vi.unstubAllGlobals(); resetDataJsonCache() })
  const page = () => render(<MemoryRouter><ShortTermTheme /></MemoryRouter>)
  const plain = (id: string) => document.querySelector(`#${id} .pf-plain`)!.textContent

  it('卡片结论跟着检验结果走，没通过时写明只看不买', () => {
    expect(plainConclusion(null, null)).toMatchObject({ title: '这些短线做法还没有完整结果', tone: 'missing' })
    const data = asUiData(ui)!
    expect(plainConclusion(data, data)).toMatchObject({ title: `共测了 ${data.strategies.length * 2} 种短线做法，0 种通过。`, action: '今天不用按这些做法买卖。' })
    const one = { ...data, strategies: data.strategies.map((s, i) => i ? s : { ...s, verdict: '通过' }) }
    expect(plainConclusion(one, data).title).toContain('1 种通过')
    expect(plainConclusion(one, data).action).toContain('通过检验也可能亏钱')
  })

  it('有数据：五块都收着，每块一句写出结果', async () => {
    resetDataJsonCache()
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(reading), { status: 200 })))
    page()
    expect(screen.getByTestId('st-plain').textContent).toContain(`共测了 ${STRATEGIES.length + SCANS.length} 种短线做法，0 种通过。`)
    expect(screen.getByTestId('st-plain').textContent).not.toContain('第二天开盘')
    expect(document.querySelector('#st-scan .pf-body')?.textContent).toContain('成交额大的股票当天收跌 1% 以上、没跌停。')
    expect(plain('st-mood')).toBe('读取中…')
    await waitFor(() => expect(plain('st-today')).toContain(`涨停 ${reading.mood.limitUp} 只、跌停 ${reading.mood.limitDown} 只。只看不买。`))
    for (const id of ['st-mood', 'st-results', 'st-scan', 'st-today', 'st-method']) expect(document.querySelector<HTMLDetailsElement>(`#${id} > details`)!.open).toBe(false)
    expect(plain('st-results')).toContain('一种都没通过。只看不买。')
    const toggle = document.querySelector<HTMLButtonElement>('.st-research-toggle')!
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    fireEvent.click(toggle)
    expect(toggle.getAttribute('aria-expanded')).toBe('true')
    const links = document.getElementById(toggle.getAttribute('aria-controls')!)!.querySelectorAll('a')
    expect(links).toHaveLength(7)
    expect(Array.from(links, link => link.href)).toContainEqual(expect.stringMatching(/short-term-review-2026-12-29\.html$/))
  })

  it('读取失败：写还没有数据，重试按钮不藏起来', async () => {
    resetDataJsonCache()
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 500 })))
    page()
    await waitFor(() => expect(plain('st-mood')).toBe('还没有数据。'), { timeout: 5000 })
    expect(plain('st-today')).toBe('还没有数据。')
    expect(screen.getByTestId('st-plain').textContent).toContain('还没有数据')
    expect(document.querySelector<HTMLDetailsElement>('#st-mood > details')!.open).toBe(true)
  })
})

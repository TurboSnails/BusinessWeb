import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { tape, tapeInputs, type Tape } from './tape'

const day = '2026-12-16'

const surge = {
  asOf: day,
  thresholds: { volumeRatio: 3 },
  universe: { total: 100, scanned: 98 },
  lists: {
    volume: [
      { symbol: 'AAA', name: 'Alpha', volumeRatio: 9.5, change1d: 4.2, volume: 1_200_000 },
      { symbol: 'BBB', name: 'Beta', volumeRatio: 4.1, change1d: -1.5, volume: 800_000 },
      { symbol: 'BAD', name: 'Skip', volumeRatio: null, change1d: 1, volume: 1 },
      { symbol: 'CCC', name: 'Gamma', volumeRatio: 3.2, change1d: 0, volume: 500_000 },
      { symbol: 'DDD', name: 'Delta', volumeRatio: 3.1, change1d: 2, volume: 400_000 },
      { symbol: 'EEE', name: 'Echo', volumeRatio: 3.05, change1d: 1, volume: 300_000 },
      { symbol: 'FFF', name: 'Foxtrot', volumeRatio: 3.01, change1d: 1, volume: 200_000 },
    ],
  },
}

const trending = {
  asOf: day,
  sources: {
    yahoo: {
      label: 'Yahoo Finance 热门代码',
      ok: true,
      rows: [
        { rank: 1, symbol: 'MU', name: 'Micron', changePct: 7.8 },
        { rank: 2, symbol: 'NVDA', name: 'NVIDIA', changePct: -1.2 },
      ],
    },
    apewisdom: { label: 'ApeWisdom', ok: true, rows: [{ rank: 1, symbol: 'GME', name: 'GameStop', changePct: 2, mentions: 900 }] },
  },
}

const plates = {
  asOf: '2026-12-17',
  industry: [
    { name: '半导体', amount: 1807.2, pct: 0.47, zt: 1 },
    { name: '通信设备', amount: 1043.3, pct: 1.81, zt: 5 },
    { name: '元件', amount: 733.2, pct: 1.08, zt: 0 },
    { name: '缺额', amount: null, pct: 1, zt: 0 },
    { name: '汽车零部件', amount: 567.3, pct: 0.72, zt: 5 },
    { name: '通用设备', amount: 566.1, pct: 0.87, zt: 1 },
    { name: '多余', amount: 100, pct: 0, zt: 0 },
  ],
  groups: {
    concept: [
      { name: '国防军工', count: 6, maxBoards: 3, pct: 0.45, stocks: [{ name: '电科芯片', boards: 3 }] },
      { name: '参股金融', count: 5, maxBoards: 4, pct: -0.35, stocks: [{ name: '某股', boards: 4 }] },
      { name: '无连板', count: 3, maxBoards: 0, pct: 1, stocks: [] },
    ],
    industry: [],
  },
}

function titles(rows: Tape[]): string[] {
  return rows.map(t => t.title)
}

it('导出各市场所需数据名（无 .json）', () => {
  expect(tapeInputs).toEqual({
    us: ['us-volume-surge', 'us-trending'],
    qqq: ['us-volume-surge', 'us-trending'],
    cn: ['kpl-plates'],
    hk: ['ths-tab-hk'],
  })
})

it('美股区分成交异动与关注度，每组最多 5 行，标全市场路由', () => {
  const us = tape('us', { 'us-volume-surge': surge, 'us-trending': trending }, day)
  const qqq = tape('qqq', { 'us-volume-surge': surge, 'us-trending': trending }, day)
  expect(titles(us)).toEqual(['成交量异动', '关注度'])
  expect(us).toEqual(qqq)
  expect(us[0].rows).toHaveLength(5)
  expect(us[0].rows.map(r => r.name)).toEqual(['Alpha（AAA）', 'Beta（BBB）', 'Gamma（CCC）', 'Delta（DDD）', 'Echo（EEE）'])
  expect(us[0].rows[0].value).toMatch(/^成交是平时的 [\d.]+ 倍$/)
  expect(us[0].note).toMatch(/美股样本/)
  expect(us[0].to).toBe('/invest/us-data?tab=volume-surge')
  expect(us[1].rows.map(r => r.name)).toEqual(['MU', 'NVDA'])
  expect(us[1].rows[0].value).toBe('#1')
  expect(us[1].source).toMatch(/Yahoo/)
  expect(us[1].to).toBe('/invest/us-data?tab=trending')
  expect(us[1].note).toMatch(/关注度/)
})

it('美股两榜独立更新，保留各自日期并排除晚于查询日的榜单', () => {
  const earlier = '2026-12-15'
  const data = { 'us-volume-surge': surge, 'us-trending': { ...trending, asOf: earlier } }
  expect(tape('us', data, day).map(group => [group.title, group.date])).toEqual([
    ['成交量异动', day],
    ['关注度', earlier],
  ])
  expect(titles(tape('us', data, earlier))).toEqual(['关注度'])
})

it('非法 day、未来 asOf、坏结构不产出；yahoo 不可用时回退 apewisdom', () => {
  expect(tape('us', { 'us-volume-surge': surge, 'us-trending': trending }, '2026-13-40')).toEqual([])
  expect(tape('us', { 'us-volume-surge': { ...surge, asOf: '2026-12-17' }, 'us-trending': trending }, day)).toEqual([
    expect.objectContaining({ title: '关注度' }),
  ])
  expect(tape('us', { 'us-volume-surge': { asOf: day }, 'us-trending': { asOf: day, sources: {} } }, day)).toEqual([])
  const fallback = tape('us', {
    'us-trending': {
      asOf: day,
      sources: {
        yahoo: { label: 'Yahoo', ok: false, rows: [{ rank: 1, symbol: 'X', changePct: 1 }] },
        apewisdom: trending.sources.apewisdom,
      },
    },
  }, day)
  expect(fallback).toHaveLength(1)
  expect(fallback[0].rows[0]).toMatchObject({ name: 'GME', detail: expect.stringContaining('提及') })
})

it('A 股给出行业成交额与热点涨停，不用主力净额口径', () => {
  const cn = tape('cn', { 'kpl-plates': plates }, '2026-12-17')
  expect(titles(cn)).toEqual(['行业成交额', '热点涨停'])
  expect(cn[0].rows).toHaveLength(5)
  expect(cn[0].rows[0]).toMatchObject({ name: '半导体', value: '1,807.2 亿元' })
  expect(cn[0].note).toMatch(/不能据此推断主力资金流向/)
  expect(cn[0].to).toBe('/market-mood/plates')
  expect(cn[1].rows[0]).toMatchObject({ name: '参股金融', value: '最高 4 连板 · 5 家' })
  expect(cn[1].note).toMatch(/连板/)
  expect(tape('cn', { 'kpl-plates': plates }, day)).toEqual([])
})

it('仅展示当日或此前的港股通榜单', () => {
  const hkFile = JSON.parse(readFileSync('public/data/ths-tab-hk.json', 'utf8'))
  expect(tape('hk', { 'ths-tab-hk': hkFile }, '2000-01-01')).toEqual([])
  expect(tape('hk', {}, '2026-12-17')).toEqual([])
})

it('真实样本：美股两份与 A 股板块可产出有限行，港股按通道分列', () => {
  const volume = JSON.parse(readFileSync('public/data/us-volume-surge.json', 'utf8'))
  const trend = JSON.parse(readFileSync('public/data/us-trending.json', 'utf8'))
  const kpl = JSON.parse(readFileSync('public/data/kpl-plates.json', 'utf8'))
  const hk = JSON.parse(readFileSync('public/data/ths-tab-hk.json', 'utf8'))
  const usDay = volume.asOf
  const dates = new Map([['成交量异动', volume.asOf], ['关注度', trend.asOf]])
  const us = tape('us', { 'us-volume-surge': volume, 'us-trending': trend }, usDay)
  expect(us.length).toBeGreaterThanOrEqual(1)
  expect(us.length).toBeLessThanOrEqual(2)
  for (const group of us) {
    expect(group.date).toBe(dates.get(group.title))
    expect(group.date <= usDay).toBe(true)
    expect(group.rows.length).toBeGreaterThan(0)
    expect(group.rows.length).toBeLessThanOrEqual(5)
    expect(group.note).toMatch(/美股样本/)
  }
  const cn = tape('cn', { 'kpl-plates': kpl }, kpl.asOf)
  expect(titles(cn)).toEqual(['行业成交额', '热点涨停'])
  expect(cn[0].rows[0].value).toMatch(/亿元/)
  expect(cn[1].rows[0].value).toMatch(/连板/)
  const south=tape('hk', { 'ths-tab-hk': hk }, hk.asOf)
  expect(south.map(s=>s.title)).toEqual(['港股通（沪）','港股通（深）'])
  expect(south[0].date).toBe(hk.south.asOf)
  expect(south[0].rows[0].value).toContain('亿港元')
})

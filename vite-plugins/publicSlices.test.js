import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { DESK_SERIES, PRICE_TAIL, PUBLIC_SLICES, buildSlice } from './publicSlices.mjs'
import { parsePosture } from '../src/features/invest-desk/posture'
import { makeBoard, inputs } from '../src/features/invest-desk/model'
import { monthDrop } from '../src/features/invest-home/useDailyOwner'
import { evaluateQqqRisk } from '../src/features/combined-strategy/qqqRisk'
import { OWNER_ENTRY } from '../src/features/investment-plan/ownerPortfolio'
import { ownerMarks } from '../src/features/investment-plan/ownerMarks'
import { recentBook } from '../src/features/investment-plan/components/useOwnerHistory'
import { parseReviewedGates } from '../src/features/research/reviewedGates'
import { recentReports } from '../src/features/invest-home/ownerModel'
import { stockWarning } from '../src/features/invest-home/useDailyOwner'
import { parseEarningsTrack } from '../src/features/research-hub/earningsTrack'
import { datasetPayload } from '../src/utils/datasetEnvelope'
import { asDetailMap, latestPeriod, sortRows } from '../src/features/etf-uptrend/model'

const read = file => JSON.parse(fs.readFileSync(path.resolve('public/data', file), 'utf8'))
const readIf = file => fs.existsSync(path.resolve('public/data', file)) ? read(file) : undefined
const build = async to => {
  const text = await buildSlice(PUBLIC_SLICES.find(s => s.to === `data/${to}`))
  expect(text, to).not.toBeNull()
  return { text, body: JSON.parse(text) }
}

describe('public slices', () => {
  it('us-market-volume.json 与完整文件里的 series.volume 完全一致', async () => {
    const { text, body } = await build('us-market-volume.json')
    expect(body).toEqual({ series: { volume: read('us-market-data.json').series.volume } })
    expect(Buffer.byteLength(text)).toBeLessThan(80 * 1024)
  })

  it('源文件缺失时不生成切片', async () => {
    expect(await buildSlice({ from: 'data/does-not-exist.json', to: 'x.json', pick: d => d })).toBeNull()
  })

  it('作者持仓的小份价格算出的市值与完整价格一致', async () => {
    const codes = Object.keys(OWNER_ENTRY.prices)
    const { text, body } = await build('owner-marks-prices.json')
    const recent = recentBook(body, codes, OWNER_ENTRY.asOf.slice(0, 10))
    const full = Object.fromEntries(codes.map(code => [code, read(`portfolio-prices/${code}.json`)]))
    expect(ownerMarks(OWNER_ENTRY, recent, null)).toEqual(ownerMarks(OWNER_ENTRY, full, null))
    expect(Buffer.byteLength(text)).toBeLessThan(200 * 1024)
  })

  it('小份价格和当前持仓对不上时不用它', () => {
    expect(recentBook({ from: '2000-01-03', series: {} }, ['QQQ'], '2026-12-16')).toBeNull()
    expect(recentBook({ from: '2026-12-16', series: {} }, ['QQQ'], '2026-12-16')).toBeNull()
  })

  it('市场面板用切片算出的读数与完整文件一致', async () => {
    const slices = {
      'us-market-data': (await build('us-market-desk.json')).body,
      'portfolio-prices/SPY': (await build('portfolio-prices-recent/SPY.json')).body,
      'portfolio-prices/QQQ': (await build('portfolio-prices-recent/QQQ.json')).body,
    }
    const day = new Date().toISOString().slice(0, 10)
    for (const market of ['us', 'qqq']) {
      const full = Object.fromEntries(inputs[market].map(key => [key, readIf(`${key}.json`)]))
      const sliced = { ...full, ...Object.fromEntries(Object.entries(slices).filter(([key]) => key in full)) }
      expect(makeBoard(market, day, sliced)).toEqual(makeBoard(market, day, full))
    }
    for (const key of Object.keys(slices['us-market-data'].series)) expect(Object.keys(DESK_SERIES)).toContain(key)
  })

  it('QQQ 回撤提醒用切片算出的结果与完整文件一致', async () => {
    const { body } = await build('portfolio-prices-recent/QQQ.json')
    expect(body.dates).toHaveLength(PRICE_TAIL)
    const full = read('portfolio-prices/QQQ.json')
    const now = new Date(Date.parse(full.fetchedAt ?? full.generatedAt) + 3600_000)
    expect(evaluateQqqRisk(body, now)).toEqual(evaluateQqqRisk(full, now))
  })

  it('宏观攻守近段与完整日线给出同一个结论', async () => {
    const { text, body } = await build('macro-posture-recent.json')
    const full = read('macro-posture-daily.json')
    const day = new Date().toISOString().slice(0, 10)
    expect(parsePosture(body, day).summary).toEqual(parsePosture(full, day).summary)
    expect(monthDrop(body.rows, full.end)).toBe(monthDrop(full.rows, full.end))
    expect(body.rows).toEqual(full.rows.slice(-body.rows.length))
    expect(Buffer.byteLength(text)).toBeLessThan(20 * 1024)
  })

  it('日线有坏行时不切，页面照旧读完整文件判缺失', async () => {
    const slice = PUBLIC_SLICES.find(s => s.to === 'data/macro-posture-recent.json')
    const full = read('macro-posture-daily.json')
    full.rows[5] = ['bad']
    const dir = fs.mkdtempSync(path.join((await import('node:os')).tmpdir(), 'slice-'))
    fs.mkdirSync(path.join(dir, 'data'))
    fs.writeFileSync(path.join(dir, slice.from), JSON.stringify(full))
    expect(await buildSlice(slice, dir)).toBeNull()
    fs.rmSync(dir, { recursive: true, force: true })
  })

  it('复核过的公司清单与公司库一致', async () => {
    const { body } = await build('company-gates.json')
    expect(parseReviewedGates(body)).toEqual(parseReviewedGates(read('company-refs.json')))
  })

  it('个股预警只用最新读数就能得出同样的结论', async () => {
    const { text, body } = await build('macro-us-latest.json')
    expect(stockWarning(body)).toEqual(stockWarning(read('macro-us.json')))
    expect(Buffer.byteLength(text)).toBeLessThan(10 * 1024)
  })

  it('作者持仓的最近财报与完整记录一致', async () => {
    const { body } = await build('earnings-track-owner.json')
    const parse = raw => parseEarningsTrack(datasetPayload(raw)).data
    const full = parse(read('earnings-track.json'))
    for (const day of [full.asOf, '2026-10-20', '2027-01-25']) expect(recentReports(parse(body), day)).toEqual(recentReports(full, day))
  })

  it('主升浪列表用切片排出的顺序和区间与完整文件一致', async () => {
    const { body } = await build('etf-uptrend/detail-latest.json')
    const sliced = asDetailMap(body)
    const full = asDetailMap(read('etf-uptrend/detail.json'))
    const codes = Object.keys(full)
    expect(Object.keys(sliced)).toEqual(codes)
    for (const code of codes) expect(latestPeriod(sliced[code])).toEqual(latestPeriod(full[code]))
    const rows = codes.map(code => [code, code, 0])
    for (const key of ['start', 'dur', 'rise', 'steps']) {
      expect(sortRows(rows, { key, dir: 'desc' }, sliced)).toEqual(sortRows(rows, { key, dir: 'desc' }, full))
    }
  })
})

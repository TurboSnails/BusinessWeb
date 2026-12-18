import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { mergeSnapshots, snapshotSchema } from './data'

describe('public/data/daily-analysis.json', () => {
  const body = JSON.parse(readFileSync(resolve(__dirname, '../../../public/data/daily-analysis.json'), 'utf8'))

  it('每个归档快照都符合页面读取的格式，日期唯一且不超过 60 个', () => {
    expect(body.schemaVersion).toBe(1)
    expect(body.snapshots.length).toBeLessThanOrEqual(60)
    for (const snapshot of body.snapshots) expect(() => snapshotSchema.parse(snapshot), snapshot.dataDate).not.toThrow()
    const dates = body.snapshots.map((snapshot: { dataDate: string }) => snapshot.dataDate)
    expect(new Set(dates).size).toBe(dates.length)
  })

  it('同日完整涨跌统计补全空值并修复同版本缓存，不覆盖主数据或混入不同交易日', () => {
    const sample = body.snapshots[0]
    const metrics = { ...sample.metrics, upCount: null, downCount: null }
    const breadth = { status: 'ready', up: 30, down: 15, flat: 4, suspended: 1, total: 50 }
    const raw = { ...sample, metrics, sentiment: { asOf: sample.dataDate, breadth } }
    const parsed = snapshotSchema.parse(raw)
    expect(parsed.metrics).toMatchObject({ upCount: 30, downCount: 15 })
    const cached = snapshotSchema.parse({ ...raw, sentiment: undefined })
    expect(mergeSnapshots([cached], [parsed])[0].metrics).toEqual(parsed.metrics)
    for (const sentiment of [
      { asOf: '2001-01-01', breadth },
      { asOf: sample.dataDate, breadth: { ...breadth, status: 'incomplete' } },
      { asOf: sample.dataDate, breadth: { ...breadth, total: 51 } },
    ]) expect(snapshotSchema.parse({ ...raw, sentiment }).metrics).toEqual(metrics)
    const primary = { ...metrics, upCount: 22, downCount: 25 }
    expect(snapshotSchema.parse({ ...raw, metrics: primary }).metrics).toEqual(primary)
  })

  it('标为 ready 的榜单来源一定有 5 只股票，没有数据的来源不标 ready', () => {
    for (const snapshot of body.snapshots) {
      for (const [id, key] of [['amountRank', 'amount'], ['turnoverRank', 'turnover']] as const) {
        const source = snapshot.sources.find((row: { id: string }) => row.id === id)
        if (source?.status === 'ready') expect(snapshot.rankings[key], `${snapshot.dataDate} ${id}`).toHaveLength(5)
        if (!snapshot.rankings[key].length) expect(source?.status, `${snapshot.dataDate} ${id}`).not.toBe('ready')
      }
    }
  })

  it('daily-analysis-latest.json 只含归档里最新的一个快照（观察盘读它）', () => {
    const latest = JSON.parse(readFileSync(resolve(__dirname, '../../../public/data/daily-analysis-latest.json'), 'utf8'))
    expect(latest.schemaVersion).toBe(1)
    expect(latest.snapshots).toEqual(body.snapshots.slice(0, 1))
  })
})

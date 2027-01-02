// @vitest-environment node
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { unwrapDataset } from '../../utils/datasetEnvelope'
import type { DatasetResult } from '../../utils/dataJson'
import { checkedFile, forwardScreenNotice, matchesPreset, type FqFiles } from './integrity'

function file<K extends keyof FqFiles>(kind: K): DatasetResult<FqFiles[K]> {
  const json = JSON.parse(readFileSync('public/data/fundamental-quant/' + kind + '-cn.json', 'utf8'))
  const { data, meta } = unwrapDataset(json)
  return { data: data as FqFiles[K], meta, freshness: null }
}

describe('基本面量化公开契约', () => {
  it('已发布三份文件和研究身份表兼容，静态证据不会因年代久远而失效', () => {
    const screen = checkedFile('screen', file('screen'))
    const evidence = checkedFile('evidence', file('evidence'))
    const forward = checkedFile('forward', file('forward'))
    expect(evidence.notice).toBeUndefined()
    for (const preset of screen.data.presets) {
      const item = evidence.data.items.find(row => row.kind === 'preset' && row.key === preset.key)!
      expect(matchesPreset(item, preset)).toBe(true)
    }
    if (screen.data.asof === forward.data.snapshots.at(-1)?.asof) {
      expect(forwardScreenNotice(forward.data, screen.data)).toBeNull()
    }
  })
})

describe('拒绝错误的截面和判定', () => {
  it('跨过北京时间月界时标出缺月，受限截面保留历史浏览，未来截面拦截', () => {
    const result = file('screen')
    const asof = result.data.asof
    const generated = asof + 'T07:00:00Z'
    result.data.generatedAt = result.meta!.generatedAt = generated
    delete result.data.asofNote
    result.meta!.status = 'complete'
    const date = new Date(asof)
    const boundary = Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 2, 1, -8)
    expect(checkedFile('screen', result, boundary - 1).notice).toBeUndefined()
    expect(checkedFile('screen', result, boundary).notice).toContain('上月末')
    result.meta!.status = 'partial'
    expect(checkedFile('screen', result, boundary - 1).notice).toContain('仅供历史研究')
    expect(() => checkedFile('screen', result, Date.parse(generated) - 1)).toThrow()
    result.data.generatedAt = result.meta!.generatedAt = asof + 'T06:59:59Z'
    expect(() => checkedFile('screen', result, boundary)).toThrow()
  })

  it('截面不接受错位的列、未来财报、重复代码、伪造入选和被替换的预设', () => {
    const result = file('screen')
    const { rows, presets } = result.data
    const reject = () => expect(() => checkedFile('screen', result)).toThrow()
    const first = rows.code[0]
    rows.code[0] = rows.code[1]
    reject()
    rows.code[0] = first
    const oldPeriod = rows.reportPeriod[0]
    rows.reportPeriod[0] = '2099-12-31'
    reject()
    rows.reportPeriod[0] = oldPeriod
    const top = rows.top.cn_multi4
    const oldTop = top[0]
    top[0] = oldTop ? 0 : 1
    reject()
    top[0] = oldTop
    const oldScore = rows.scores.cn_multi4.pop()!
    reject()
    rows.scores.cn_multi4.push(oldScore)
    const old = presets[0]
    presets[0] = { ...old, verdict: old.verdict === 'lockbox_passed' ? 'reference' : 'lockbox_passed' }
    reject()
    presets[0] = { ...old, components: old.components.slice(1) }
    reject()
    presets[0] = old
    expect(checkedFile('screen', result).data).toBe(result.data)
    result.meta!.asOf = null
    reject()
  })

  it('同名重跑、拼接验证、丢月和重复记录均不能继承历史证据', () => {
    const result = file('evidence')
    const { items } = result.data
    const reject = () => expect(() => checkedFile('evidence', result)).toThrow()
    const original = items.find(i => i.key === 'cn_multi4')!
    const at = items.indexOf(original)
    for (const change of [
      { explore: { ...original.explore, trialId: 'new' } },
      { validate: undefined }, { validate: { ...original.validate!, configHash: 'other' } },
      { series: { ...original.series, topCap: original.series.topCap.slice(1) } },
      { series: { ...original.series, date: [original.series.date[1], ...original.series.date.slice(1)] } },
      { verdictSource: 'other' }, { posthoc: !original.posthoc },
    ]) {
      items[at] = { ...original, ...change }
      reject()
    }
    items[at] = original
    expect(checkedFile('evidence', result).data).toBe(result.data)
    items.push(original)
    reject()
  })
})

describe('冻结名单与正式记录', () => {
  function first() {
    const result = file('forward')
    const { data, meta } = result
    const snapshot = data.snapshots[0]
    delete snapshot.realized
    data.snapshots = [snapshot]
    data.generatedAt = meta!.generatedAt = '2026-12-31T16:01:00Z'
    meta!.asOf = snapshot.asof
    data.official[0].months = []
    return result
  }

  it('官方记录必须是同一预注册候选，按 UTC 已结束月份从首月连续入账', () => {
    const result = first()
    const record = result.data.official[0]
    record.months = [{ period: '2026-12', value: 0 }]
    const reject = () => expect(() => checkedFile('forward', result)).toThrow()
    reject()
    result.data.generatedAt = result.meta!.generatedAt = '2027-01-01T00:00:00Z'
    const now = Date.parse(result.data.generatedAt)
    expect(checkedFile('forward', result, now).data).toBe(result.data)
    record.months.push(record.months[0])
    reject()
    record.months = []
    record.metric = 'tmu_cap'
    reject()
    record.metric = 'tmu_ew'
    record.source = 'other'
    reject()
  })

  it('拦截重复月份、提前加入的预设、错误权重、未来冻结、跨期或缺预设的收益', () => {
    const result = first()
    const [snapshot] = result.data.snapshots
    const target = snapshot.holdings.cn_multi4!
    const reject = () => expect(() => checkedFile('forward', result)).toThrow()
    result.data.snapshots.push(snapshot)
    reject()
    result.data.snapshots.pop()
    snapshot.holdings.cn_ep_ttm_neutral = target
    reject()
    delete snapshot.holdings.cn_ep_ttm_neutral
    const weight = target.wCap[0]
    target.wCap[0] = 2
    reject()
    target.wCap[0] = weight
    const frozen = snapshot.frozenAt
    snapshot.frozenAt = '2027-01-01T00:00:00Z'
    reject()
    snapshot.frozenAt = frozen
    snapshot.realized = {
      periodEnd: '2026-12-31', netOfCost: true, univEw: 0, univCap: 0,
      byPreset: Object.fromEntries(Object.keys(snapshot.holdings).map(key => [key, { topEw: 0, topCap: 0 }])),
    }
    reject()
    result.data.generatedAt = result.meta!.generatedAt = '2027-01-01T00:00:00Z'
    expect(checkedFile('forward', result, Date.parse(result.data.generatedAt)).data).toBe(result.data)
    snapshot.realized.periodEnd = '2026-11-30'
    reject()
    snapshot.realized.periodEnd = '2026-12-31'
    delete snapshot.realized.byPreset.cn_multi4
    reject()
  })

  it('不同截面、冻结名单顺序或目标权重变化时隔离个股资料', () => {
    const screen = file('screen').data
    const forward = file('forward').data
    const snapshot = forward.snapshots.at(-1)!
    expect(forwardScreenNotice(forward, null)).toBeTruthy()
    expect(forwardScreenNotice(forward, { ...screen, asof: '1990-01-01' })).toBeTruthy()
    // 合成同日冻结名单，检查排序和权重。其余键不参与本例。
    const key = 'cn_multi4'
    screen.presets = screen.presets.filter(p => p.key === key)
    screen.asof = snapshot.asof
    screen.rows.code = ['600000', '600001']
    screen.rows.mcapFloat = [60, 40]
    screen.rows.rank[key] = [2, 1]
    screen.rows.top[key] = [1, 1]
    const target = { code: ['600001', '600000'], wCap: [0.4, 0.6] }
    snapshot.holdings[key] = target
    expect(forwardScreenNotice(forward, screen)).toBeNull()
    target.code.reverse()
    expect(forwardScreenNotice(forward, screen)).toContain('不一致')
    target.code.reverse()
    target.wCap = [0.45, 0.55]
    expect(forwardScreenNotice(forward, screen)).toContain('不一致')
  })
})

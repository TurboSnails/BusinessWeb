import { describe, expect, it } from 'vitest'
import { factorPairs } from './factorPairs'

type Obj = Record<string, unknown>
const cnFrozen: Record<string, Obj> = {
  cn_sue: { id: 'K1', metric: 'tmu_cap', source_hash: '5e60044b630a', params_hash: '2f0d6888b739', config_hash: 'efc06e526d76' },
  cn_sur: { id: 'K2', metric: 'tmu_cap', source_hash: 'e4013d23f458', params_hash: '8f32cce74a31', config_hash: 'efc06e526d76' },
  turnover_vol_20d: { id: 'K3', metric: 'tmu_ew', source_hash: '864ea3375908', params_hash: 'ba71e90221ca', config_hash: '97643c4fdcb6' },
  cn_multi4: { id: 'K4', prereg: '24ce2039', metric: 'tmu_ew', source_hash: '005c85c7cbcc', params_hash: '8181f7de3f67', config_hash: 'efc06e526d76' },
}
const monthLabel = (i: number) => {
  const t = 2026 * 12 + 11 + i
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`
}

type Leg = [top: number, univ: number] | [ret: number]
/** [top, univ] 写两腿，[ret] 只写旧档超额。 */
function rowsOf(legs: Leg[]): Obj[] {
  let sum = 0
  return legs.map((l, i) => {
    const ret = l.length === 2 ? l[0] - l[1] : l[0]
    sum += ret
    return {
      month: monthLabel(i),
      period_end: `${monthLabel(i)}-28`,
      ret,
      ...(l.length === 2 ? { top_ret: l[0], univ_ret: l[1] } : {}),
      n_periods: i + 1,
      cum_mean: sum / (i + 1),
      nw_t: null,
      withdraw_trigger: false,
      frozen_at: '2027-01-02T00:00:00+00:00',
    }
  })
}
function cnDoc(rows: Record<string, Obj[]> = {}): Obj {
  const candidates: Obj = {}
  for (const [name, c] of Object.entries(cnFrozen)) candidates[name] = { ...c, withdrawn: false, rows: rows[name] ?? [] }
  return { generated_at: '2026-11-27T00:00:00+00:00', market: 'cn', prereg: '001087bd', lockbox_end: '2026-11-30', note: '', rule: '', candidates }
}
function hkDoc(rows: Obj[]): Obj {
  return {
    generated_at: '2026-11-28T00:00:00+00:00', market: 'hk', prereg: '6dc801f9', lockbox_end: '2026-11-30',
    candidates: {
      hk_vqs52: { id: 'H1', prereg: '6dc801f9', metric: 'tmu_ew', source_hash: '7663e476652b', params_hash: '7a42a11f2fa5', config_hash: '14a984b84f02', withdrawn: false, rows },
    },
  }
}
const TODAY = '2027-03-05' // 已结束月份：2026-12、2027-01、2027-02

describe('因子前推配对净值', () => {
  it('手算：A 股 K1 逐月复利，基点 2026-11 月末为 1，两腿各自复利', () => {
    const f = factorPairs('factorlab-cn', cnDoc({ cn_sue: rowsOf([[0.05, 0.03], [-0.02, -0.01], [0.03, 0.01]]) }), TODAY)
    expect(f.mode).toBe('ready')
    expect(f.points.map(p => p.date)).toEqual(['2026-11-30', '2026-12-31', '2027-01-31', '2027-02-28'])
    expect(f.points[0]).toEqual({ date: '2026-11-30', nav: 1, benchmark: 1 })
    expect(f.points[1].nav).toBeCloseTo(1.05, 12)
    expect(f.points[1].benchmark).toBeCloseTo(1.03, 12)
    expect(f.points[2].nav).toBeCloseTo(1.029, 12)
    expect(f.points[2].benchmark).toBeCloseTo(1.0197, 12)
    expect(f.points[3].nav).toBeCloseTo(1.05987, 12)
    expect(f.points[3].benchmark).toBeCloseTo(1.029897, 12)
    expect(f.benchmark).toContain('市值加权')
    expect(f.choices).toBeUndefined()
    expect(f.cadence).toBe('monthly')
    expect(f.waiting).toBeUndefined()
  })

  it('不把超额当净值：净值与基准各自复利', () => {
    const f = factorPairs('factorlab-cn', cnDoc({ cn_sue: rowsOf([[0.05, 0.03], [-0.02, -0.01]]) }), TODAY)
    expect(f.points[1].nav).not.toBeCloseTo(1.02, 6)
    expect(f.points[1].benchmark).not.toBeCloseTo(1, 6)
  })

  it('多个候选：默认首个登记候选，其余按各自两腿放 choices，不含默认', () => {
    const f = factorPairs(
      'factorlab-cn',
      cnDoc({
        cn_sue: rowsOf([[0.05, 0.03]]),
        cn_sur: rowsOf([[0.02, 0.01]]),
        turnover_vol_20d: rowsOf([[0.04, 0.0]]),
        cn_multi4: rowsOf([[-0.1, -0.05]]),
      }),
      '2027-01-05',
    )
    expect(f.mode).toBe('ready')
    expect(f.points[1].nav).toBeCloseTo(1.05, 12)
    expect(f.choices).toHaveLength(3)
    expect(f.choices!.map(c => c.label.slice(0, 2))).toEqual(['K2', 'K3', 'K4'])
    expect(f.choices![0].points[1].date).toBe('2026-12-31')
    expect(f.choices![0].points[1].nav).toBeCloseTo(1.02, 12)
    expect(f.choices![0].points[1].benchmark).toBeCloseTo(1.01, 12)
    expect(f.choices![1].label).toContain('等权')
    expect(f.choices![1].points[1].benchmark).toBeCloseTo(1, 12)
    expect(f.choices![2].points[1].nav).toBeCloseTo(0.9, 12)
    expect(f.choices![2].points[1].benchmark).toBeCloseTo(0.95, 12)
  })

  it('港股 H1 等权，文字说明基准、策略与局限', () => {
    const f = factorPairs('factorlab-hk', hkDoc(rowsOf([[0.02, 0.01]])), '2027-01-10')
    expect(f.mode).toBe('ready')
    expect(f.points[1].nav).toBeCloseTo(1.02, 12)
    expect(f.points[1].benchmark).toBeCloseTo(1.01, 12)
    expect(f.benchmark).toContain('等权')
    expect(f.note).toContain('H1 hk_vqs52')
    expect(f.note).toContain('局限')
    expect(f.note).toContain('不含成本')
    expect(f.note).not.toMatch(/[；;]/)
  })

  it('旧档只有超额：restricted，不出点', () => {
    const f = factorPairs('factorlab-cn', cnDoc({ cn_sue: rowsOf([[0.01], [-0.02]]) }), TODAY)
    expect(f.mode).toBe('restricted')
    expect(f.points).toEqual([])
    expect(f.error).toContain('旧档只有超额')
  })

  it('旧档月份在前、新档在后：两腿缺 2026-12，restricted', () => {
    const f = factorPairs('factorlab-cn', cnDoc({ cn_sue: rowsOf([[0.01], [0.02, 0.01]]) }), TODAY)
    expect(f.mode).toBe('restricted')
    expect(f.points).toEqual([])
  })

  it('默认候选无两腿而其余有：不改默认，restricted', () => {
    const f = factorPairs('factorlab-cn', cnDoc({ cn_sue: rowsOf([[0.01]]), cn_sur: rowsOf([[0.02, 0.01]]) }), '2027-01-05')
    expect(f.mode).toBe('restricted')
    expect(f.points).toEqual([])
    expect(f.choices).toBeUndefined()
  })

  it('非默认候选无两腿：默认照出，note 注明未配对', () => {
    const f = factorPairs('factorlab-cn', cnDoc({ cn_sue: rowsOf([[0.05, 0.03]]), cn_sur: rowsOf([[0.01]]) }), '2027-01-05')
    expect(f.mode).toBe('ready')
    expect(f.choices).toBeUndefined()
    expect(f.note).toContain('未能配对：K2 cn_sur')
  })

  it('缺失：无记账行时沿用 waiting，不出点', () => {
    const f = factorPairs('factorlab-cn', cnDoc(), '2026-12-18')
    expect(f.mode).toBe('waiting')
    expect(f.points).toEqual([])
    expect(f.waiting).toBe(true)
  })

  it('未来：月份未结束或 generated_at 晚于今日，一律 invalid', () => {
    const rows = rowsOf([[0.05, 0.03], [-0.02, -0.01]])
    const f = factorPairs('factorlab-cn', cnDoc({ cn_sue: rows }), '2027-01-15') // 2027-01 未结束
    expect(f.mode).toBe('invalid')
    expect(f.points).toEqual([])
    const doc = { ...cnDoc({ cn_sue: rowsOf([[0.05, 0.03]]) }), generated_at: '2027-12-01T00:00:00+00:00' }
    expect(factorPairs('factorlab-cn', doc, '2027-01-05').mode).toBe('invalid')
  })

  it('错配：两腿之差与 ret 不符、只写一条腿、非数、跌破 −100%、市场或来源错配，均 invalid', () => {
    const base = () => rowsOf([[0.05, 0.03], [-0.02, -0.01]])
    const patch = (fn: (r: Obj[]) => void) => {
      const r = base()
      fn(r)
      return factorPairs('factorlab-cn', cnDoc({ cn_sue: r }), TODAY)
    }
    const mismatch = patch(r => { r[1].top_ret = -0.03 })
    expect(mismatch.mode).toBe('invalid')
    expect(mismatch.error).toContain('两腿之差')
    expect(mismatch.points).toEqual([])
    const half = patch(r => { delete r[1].univ_ret })
    expect(half.mode).toBe('invalid')
    expect(half.error).toContain('只写了一条')
    expect(patch(r => { r[0].top_ret = '5%' }).mode).toBe('invalid')
    expect(patch(r => { r[0].top_ret = -1.2; r[0].ret = -1.2 - 0.03 }).mode).toBe('invalid')
    expect(factorPairs('factorlab-hk', cnDoc({ cn_sue: base() }), TODAY).mode).toBe('invalid')
    expect(factorPairs('erp', '', TODAY).mode).not.toBe('ready')
    expect(factorPairs('nope', cnDoc(), TODAY).mode).toBe('invalid')
    expect(factorPairs('factorlab-cn', cnDoc(), 'bad').mode).toBe('invalid')
  })
})

import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { factors, sha256 } from './factors'

const root = resolve(__dirname, '../../..')
const read = (rel: string) => readFileSync(resolve(root, rel), 'utf8')
const nodeSha = (s: string) => createHash('sha256').update(s, 'utf8').digest('hex')

// ---------------------------------------------------------------- 自造夹具（哈希取自预注册冻结值，数字手算）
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
const periodEnd = (i: number) => `${monthLabel(i)}-28`

/** 按给定月超额序列生成冻结行；cum_mean 与撤下标记按文件的写法由夹具独立算出。 */
function rowsOf(rets: number[], nwT: (number | null)[] = []): Obj[] {
  let sum = 0
  return rets.map((ret, i) => {
    sum += ret
    const t = nwT[i] ?? null
    return {
      month: monthLabel(i),
      period_end: periodEnd(i),
      ret,
      n_periods: i + 1,
      cum_mean: sum / (i + 1),
      nw_t: t,
      withdraw_trigger: i + 1 >= 24 && t !== null && t < -1,
      frozen_at: '2027-01-02T00:00:00+00:00',
    }
  })
}
function cnDoc(rows: Record<string, Obj[]> = {}, patch: Obj = {}): Obj {
  const candidates: Obj = {}
  for (const [name, c] of Object.entries(cnFrozen)) {
    const r = rows[name] ?? []
    candidates[name] = { ...c, withdrawn: r.length > 0 && r[r.length - 1].withdraw_trigger === true, rows: r }
  }
  return { generated_at: '2026-11-27T00:00:00+00:00', market: 'cn', prereg: '001087bd', lockbox_end: '2026-11-30', note: '', rule: '', candidates, ...patch }
}
function hkDoc(rows: Obj[] = [], patch: Obj = {}): Obj {
  return {
    generated_at: '2026-11-28T00:00:00+00:00',
    market: 'hk',
    prereg: '6dc801f9',
    lockbox_end: '2026-11-30',
    candidates: {
      hk_vqs52: {
        id: 'H1', prereg: '6dc801f9', metric: 'tmu_ew', source_hash: '7663e476652b', params_hash: '7a42a11f2fa5', config_hash: '14a984b84f02',
        withdrawn: false, rows,
      },
    },
    ...patch,
  }
}

const ZERO = '0'.repeat(64)
type Spec = { date: string; tier: number; z?: number; missing?: boolean; prev_tier?: number }
/** 用 node:crypto 独立生成哈希链，不借用被测的 sha256。 */
function ledger(specs: Spec[]): { text: string; lines: string[] } {
  let prev = ZERO
  const lines = specs.map((s, i) => {
    const row: Obj = s.missing
      ? { decision_date: s.date, written_at: `${s.date}T23:00:00.000Z`, missing: true, tier: s.tier }
      : { decision_date: s.date, written_at: `${s.date}T08:00:00.000Z`, pe_lg: 12, y10: 2, erp: 6.3, z: s.z ?? 0, tier: s.tier }
    if (i === 0) row.prev_tier = s.prev_tier ?? 0.75
    row.prev_sha256 = prev
    const line = JSON.stringify(row)
    prev = nodeSha(line)
    return line
  })
  return { text: lines.map(l => `${l}\n`).join(''), lines }
}
const sixRows: Spec[] = [
  { date: '2026-12-31', tier: 1, z: 1.2, prev_tier: 0.75 },
  { date: '2027-01-29', tier: 0.5, z: -1.5 }, // 上月 100%，新进入 1
  { date: '2027-02-26', tier: 0.5, missing: true }, // 漏写沿用，不计
  { date: '2027-03-31', tier: 0.5, z: -1.1 }, // 上月已是 50%，不计
  { date: '2027-04-30', tier: 0.75, z: 0.2 },
  { date: '2027-05-31', tier: 0.5, z: -1.3 }, // 新进入 2
]

const noSemicolon = (f: ReturnType<typeof factors>) => {
  expect(f.note + f.basis + f.benchmark + (f.error ?? '')).not.toMatch(/[；;]/)
}

describe('sha256', () => {
  it('与标准向量一致', () => {
    expect(sha256('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855')
    expect(sha256('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
    expect(sha256('abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq')).toBe(
      '248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1',
    )
  })
  it('与 node:crypto 在多块与中文输入上一致', () => {
    for (const s of ['{"decision_date":"2026-12-31","tier":0.5}', '股债性价比'.repeat(40), 'x'.repeat(55), 'x'.repeat(56), 'x'.repeat(64)]) {
      expect(sha256(s)).toBe(nodeSha(s))
    }
  })
})

describe('因子前推 A 股', () => {
  it('尚无记账行：正常等待，不出路径', () => {
    const f = factors('factorlab-cn', cnDoc(), '2026-12-18')
    expect(f.mode).toBe('waiting')
    expect(f.waiting).toBe(true)
    expect(f.points).toEqual([])
    expect(f.error).toContain('尚无前推月份')
    expect(f.cadence).toBe('monthly')
    expect(f.basis).toContain('前 20%')
    expect(f.note).toContain('无法还原配对净值')
    noSemicolon(f)
  })

  it('已晚于预计首次记账月仍无行：提示核对脚本，不静默', () => {
    const f = factors('factorlab-cn', cnDoc(), '2027-03-01')
    expect(f.mode).toBe('waiting')
    expect(f.error).toContain('已晚于预计首次记账月')
  })

  it('有行：只给 restricted，描述按行手算复核，不虚构净值', () => {
    // K1 超额 +1%、−2%、+3%：累计均值 1%、−0.5%、0.6667%，三期均值 0.667%
    const rows = rowsOf([0.01, -0.02, 0.03], [null, null, 1.2])
    const f = factors('factorlab-cn', cnDoc({ cn_sue: rows }), '2027-03-05')
    expect(f.mode).toBe('restricted')
    expect(f.points).toEqual([])
    expect(f.waiting).toBeUndefined()
    expect(f.error).toContain('无法还原配对净值')
    expect(f.note).toContain('K1 cn_sue（tmu_cap）已记 3 期，末期 2027-02 月末')
    expect(f.note).toContain('累计均值 0.667%')
    expect(f.note).toContain('NW t 1.20')
    expect(f.note).toContain('K2 cn_sur 尚无记账行')
    noSemicolon(f)
  })

  it('不足 3 期的 NW t 明示暂缺，而不是写 0', () => {
    const f = factors('factorlab-cn', cnDoc({ cn_sur: rowsOf([0.004]) }), '2027-02-01')
    expect(f.mode).toBe('restricted')
    expect(f.note).toContain('NW t 暂缺')
    expect(f.note).toContain('累计均值 0.400%')
  })

  it('满 24 期且 t < −1：撤下标记与规则一致才通过，并说明已撤下', () => {
    const rets = Array(24).fill(-0.001)
    const t = Array(24).fill(-2)
    const f = factors('factorlab-cn', cnDoc({ cn_multi4: rowsOf(rets, t) }), '2029-01-01')
    expect(f.mode).toBe('restricted')
    expect(f.note).toContain('已触发撤下')
    const bad = rowsOf(rets, t)
    bad[23].withdraw_trigger = false
    const g = factors('factorlab-cn', cnDoc({ cn_multi4: bad }), '2029-01-01')
    expect(g.mode).toBe('invalid')
    expect(g.error).toContain('撤下标记与规则不符')
  })

  it('防未来：期末日晚于今日、当月未结束、锁箱内都是坏数据', () => {
    const rows = rowsOf([0.01, 0.02])
    expect(factors('factorlab-cn', cnDoc({ cn_sue: rows }), '2027-01-20').error).toContain('含未来期末日')
    // 今日在 2027-01-30，第二行 2027-01 的期末日 01-28 已过，但该月尚未结束
    const g = factors('factorlab-cn', cnDoc({ cn_sue: rows }), '2027-01-30')
    expect(g.mode).toBe('invalid')
    expect(g.error).toContain('尚未结束')
    const inBox = rowsOf([0.01])
    inBox[0].month = '2026-11'
    inBox[0].period_end = '2026-11-27'
    expect(factors('factorlab-cn', cnDoc({ cn_sue: inBox }), '2027-03-01').error).toContain('不晚于锁箱结束')
    expect(factors('factorlab-cn', cnDoc({}, { generated_at: '2027-05-01T00:00:00+00:00' }), '2027-03-01').error).toContain('generated_at 晚于今日')
  })

  it('坏数据：缺行、期数错、累计均值被改、字段缺失、候选缺失或冻结哈希被动', () => {
    const gap = rowsOf([0.01, 0.01, 0.01])
    gap[2].month = '2027-03'
    gap[2].period_end = '2027-03-28'
    expect(factors('factorlab-cn', cnDoc({ cn_sue: gap }), '2027-06-01').error).toContain('缺行')

    const n = rowsOf([0.01, 0.02])
    n[1].n_periods = 3
    expect(factors('factorlab-cn', cnDoc({ cn_sue: n }), '2027-06-01').error).toContain('累计期数应为 2')

    const cum = rowsOf([0.01, 0.02])
    cum[1].cum_mean = 0.02 // 真实应为 0.015
    expect(factors('factorlab-cn', cnDoc({ cn_sue: cum }), '2027-06-01').error).toContain('累计均值与逐月超额不符')

    const nan = rowsOf([0.01])
    nan[0].ret = null
    expect(factors('factorlab-cn', cnDoc({ cn_sue: nan }), '2027-06-01').error).toContain('缺月超额')

    const doc = cnDoc()
    delete (doc.candidates as Obj).cn_sur
    expect(factors('factorlab-cn', doc, '2027-06-01').error).toContain('缺候选 cn_sur')

    const drift = cnDoc()
    ;((drift.candidates as Obj).cn_sue as Obj).params_hash = 'deadbeef0000'
    expect(factors('factorlab-cn', drift, '2027-06-01').error).toContain('哈希与冻结值不一致')

    const extra = cnDoc()
    ;(extra.candidates as Obj).cn_other = {}
    expect(factors('factorlab-cn', extra, '2027-06-01').error).toContain('未冻结的候选')

    const wd = cnDoc({ cn_sue: rowsOf([0.01]) })
    ;((wd.candidates as Obj).cn_sue as Obj).withdrawn = true
    expect(factors('factorlab-cn', wd, '2027-06-01').error).toContain('撤下状态')
  })

  it('原件错位：市场、预注册、非对象都明确报错', () => {
    expect(factors('factorlab-cn', hkDoc(), '2027-06-01').error).toContain('市场不符')
    expect(factors('factorlab-cn', cnDoc({}, { prereg: 'abc' }), '2027-06-01').error).toContain('预注册不符')
    expect(factors('factorlab-cn', null, '2027-06-01').mode).toBe('invalid')
    expect(factors('factorlab-cn', '[]', '2027-06-01').error).toContain('不是对象')
  })
})

describe('因子前推港股', () => {
  it('无行等待，有行受限，市场错位无效', () => {
    expect(factors('factorlab-hk', hkDoc(), '2026-12-18').mode).toBe('waiting')
    const f = factors('factorlab-hk', hkDoc(rowsOf([0.005, 0.003])), '2027-02-10')
    expect(f.mode).toBe('restricted')
    expect(f.points).toEqual([])
    expect(f.note).toContain('H1 hk_vqs52（tmu_ew）已记 2 期，末期 2027-01 月末')
    expect(f.note).toContain('累计均值 0.400%') // (0.5% + 0.3%) / 2
    expect(f.basis).toContain('港股')
    noSemicolon(f)
    expect(factors('factorlab-hk', cnDoc(), '2027-02-10').error).toContain('市场不符')
  })
  it('预注册提交被改动即无效', () => {
    const doc = hkDoc()
    ;((doc.candidates as Obj).hk_vqs52 as Obj).prereg = '00000000'
    expect(factors('factorlab-hk', doc, '2027-02-10').error).toContain('预注册提交不符')
  })
})

describe('ERP 三档', () => {
  it('记录为空：首行时点前正常等待', () => {
    const f = factors('erp', '', '2026-12-18')
    expect(f.mode).toBe('waiting')
    expect(f.waiting).toBe(true)
    expect(f.points).toEqual([])
    expect(f.error).toContain('首行在 2026-12 月末交易日收盘后写入')
    expect(f.benchmark).toContain('同平均仓位')
    noSemicolon(f)
    expect(factors('erp', '\n  \n', '2027-01-10').mode).toBe('waiting')
  })

  it('记录仍为空且已过首行应写入时点：无效，不静默', () => {
    const f = factors('erp', '', '2027-01-16')
    expect(f.mode).toBe('invalid')
    expect(f.error).toContain('仍为空')
  })

  it('有行：校验哈希链后给出档位分布与贵档新进入次数（手算）', () => {
    const f = factors('erp', ledger(sixRows).text, '2027-06-05')
    expect(f.mode).toBe('restricted')
    expect(f.points).toEqual([])
    // 档位：100% 一个月，75% 一个月，50% 四个月（含漏写沿用的一个月）；新进入只有 2027-01 与 2027-05 两次
    expect(f.note).toContain('已记 6 个月')
    expect(f.note).toContain('末行决策日 2027-05-31 档位 50%')
    expect(f.note).toContain('50% 档 4 个月')
    expect(f.note).toContain('75% 档 1 个月')
    expect(f.note).toContain('100% 档 1 个月')
    expect(f.note).toContain('漏写 1 个月')
    expect(f.note).toContain('贵档新进入 2 次')
    expect(f.note).toContain('最早 2031-12 月末')
    expect(f.error).toContain('均仓要到评估期末才确定')
    noSemicolon(f)
  })

  it('首行 prev_tier 为 50% 时首行不算新进入', () => {
    const f = factors('erp', ledger([{ date: '2026-12-31', tier: 0.5, z: -1.2, prev_tier: 0.5 }]).text, '2027-01-05')
    expect(f.note).toContain('贵档新进入 0 次')
  })

  it('哈希链：改一个字、删中间行、掉头行都无效', () => {
    const { lines } = ledger(sixRows)
    const edited = [...lines]
    edited[1] = edited[1].replace('"z":-1.5', '"z":-1.4')
    expect(factors('erp', edited.map(l => `${l}\n`).join(''), '2027-06-05').error).toContain('哈希链断裂')
    const dropped = lines.filter((_, i) => i !== 2)
    expect(factors('erp', dropped.map(l => `${l}\n`).join(''), '2027-06-05').mode).toBe('invalid')
    expect(factors('erp', lines.slice(1).map(l => `${l}\n`).join(''), '2027-06-05').error).toContain('哈希链断裂')
  })

  it('缺行与重复月：哈希链完整但月份不连续也无效', () => {
    const skip = ledger([sixRows[0], sixRows[2]])
    expect(factors('erp', skip.text, '2027-06-05').error).toContain('缺行')
  })

  it('防未来：决策日晚于今日无效', () => {
    const f = factors('erp', ledger(sixRows).text, '2027-05-30')
    expect(f.mode).toBe('invalid')
    expect(f.error).toContain('含未来决策日')
  })

  it('坏数据：HTML 回退页、非法档位、缺 z、早于起点、首行缺 prev_tier、漏写档位不沿用', () => {
    expect(factors('erp', '<!doctype html><html></html>', '2027-06-05').error).toContain('不是合法 JSON')
    expect(factors('erp', ledger([{ date: '2026-12-31', tier: 0.6, z: 0 }]).text, '2027-01-05').error).toContain('档位非法')
    const noZ = ledger([{ date: '2026-12-31', tier: 1, z: 1.2 }]).lines[0].replace('"z":1.2,', '')
    expect(factors('erp', `${noZ}\n`, '2027-01-05').error).toContain('缺 z 或 erp')
    expect(factors('erp', ledger([{ date: '2026-11-30', tier: 1, z: 1.2 }]).text, '2027-01-05').error).toContain('早于 2026-12')
    const noPrev = ledger([{ date: '2026-12-31', tier: 1, z: 1.2 }]).lines[0].replace(',"prev_tier":0.75', '')
    // 去掉 prev_tier 后哈希链仍以该行原文为准，首行无上一行所以只会因缺字段失败
    expect(factors('erp', `${noPrev}\n`, '2027-01-05').error).toContain('缺 prev_tier')
    const carry = ledger([
      { date: '2026-12-31', tier: 1, z: 1.2 },
      { date: '2027-01-29', tier: 0.75, missing: true }, // 应沿用 100%
    ])
    expect(factors('erp', carry.text, '2027-02-05').error).toContain('漏写行档位应沿用上月')
    expect(factors('erp', 12, '2027-01-05').error).toContain('不是文本')
  })
})

describe('入口与参数', () => {
  it('today 非法与未知 key 明确报错', () => {
    expect(factors('erp', '', '2026-02-30').mode).toBe('invalid')
    expect(factors('erp', '', '2026-12-1').error).toContain('今日非法')
    const u = factors('other', {}, '2026-12-18')
    expect(u.mode).toBe('invalid')
    expect(u.error).toContain('未知来源')
    expect(u.points).toEqual([])
  })

  it('任何输入都不输出净值点，也不输出 ready', () => {
    for (const f of [
      factors('factorlab-cn', cnDoc({ cn_sue: rowsOf([0.01, 0.02, 0.03]) }), '2027-06-01'),
      factors('factorlab-hk', hkDoc(rowsOf([0.01, 0.02])), '2027-06-01'),
      factors('erp', ledger(sixRows).text, '2027-06-05'),
    ]) {
      expect(f.mode).not.toBe('ready')
      expect(f.points).toEqual([])
    }
  })
})

// ---------------------------------------------------------------- 真实文件：只断言与文件内容自洽的结构，不断言随时间变化的结果
describe('真实记录', () => {
  const stateFor = (rows: number) => (rows === 0 ? 'waiting' : 'restricted')

  it('中港因子记账文件可读，模式与是否已有行自洽', () => {
    for (const [key, file] of [
      ['factorlab-cn', 'docs/research/factorlab-confirm-2026Q4/forward.json'],
      ['factorlab-hk', 'docs/research/factorlab-confirm-2026Q4/forward-hk.json'],
    ] as const) {
      const doc = JSON.parse(read(file)) as { generated_at: string; candidates: Record<string, { rows: unknown[] }> }
      const total = Object.values(doc.candidates).reduce((s, c) => s + c.rows.length, 0)
      // 今日取文件写入日：之后才有的行或晚于写入日的月份都不参与断言
      const f = factors(key, doc, doc.generated_at.slice(0, 10))
      if (total === 0) expect(f.mode).toBe(stateFor(0))
      else expect(['restricted', 'invalid']).toContain(f.mode)
      expect(f.points).toEqual([])
      expect(f.mode).not.toBe('ready')
      noSemicolon(f)
    }
  })

  it('L-057 记录文件可读，空文件等待，有内容时按末行日期校验', () => {
    const text = read('public/data/erp-forward/l057.jsonl')
    const rows = text.split('\n').filter(l => l.trim().startsWith('{'))
    if (rows.length === 0) {
      expect(factors('erp', text, '2026-12-18').mode).toBe('waiting')
    } else {
      const last = JSON.parse(rows[rows.length - 1]) as { decision_date: string }
      const f = factors('erp', text, last.decision_date)
      expect(['restricted', 'invalid']).toContain(f.mode)
      expect(f.points).toEqual([])
    }
  })
})

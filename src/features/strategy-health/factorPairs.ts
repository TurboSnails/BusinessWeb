import type { Forward } from './forward'
import { factors } from './factors'

// 中港因子前推的配对净值。
// 新增冻结月份的记账行额外带 top_ret（前 20% 组合真实月收益）与 univ_ret（股票池真实月收益），
// 两腿之差等于原判定口径 ret。旧档只有超额，不能当净值，保持 restricted。
// 每个候选各自对自己的股票池复利，不混合候选，不把超额当净值。

type Obj = Record<string, unknown>
type Point = Forward['points'][number]

const BASE_DATE = '2026-11-30'
const BASE_MONTH = '2026-11'
const TOL = 1e-8

const ORDER: Record<string, { name: string; id: string; metric: string }[]> = {
  'factorlab-cn': [
    { name: 'cn_sue', id: 'K1', metric: 'tmu_cap' },
    { name: 'cn_sur', id: 'K2', metric: 'tmu_cap' },
    { name: 'turnover_vol_20d', id: 'K3', metric: 'tmu_ew' },
    { name: 'cn_multi4', id: 'K4', metric: 'tmu_ew' },
  ],
  'factorlab-hk': [{ name: 'hk_vqs52', id: 'H1', metric: 'tmu_ew' }],
}

const obj = (x: unknown): Obj | null => (x !== null && typeof x === 'object' && !Array.isArray(x) ? (x as Obj) : null)
const num = (x: unknown): number | null => (typeof x === 'number' && Number.isFinite(x) ? x : null)

function monthEnd(month: string): string {
  const y = Number(month.slice(0, 4))
  const m = Number(month.slice(5, 7))
  const d = new Date(0)
  d.setUTCFullYear(y, m, 0) // 下月 0 日 = 本月最后一天
  return `${y}-${String(m).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`
}

type Leg = { month: string; top: number; univ: number }
type Read = { kind: 'legs'; legs: Leg[] } | { kind: 'none'; why: string } | { kind: 'bad'; error: string }

function readLegs(name: string, rows: unknown): Read {
  if (!Array.isArray(rows) || rows.length === 0) return { kind: 'none', why: '尚无记账行' }
  const legs: Leg[] = []
  for (let i = 0; i < rows.length; i++) {
    const r = obj(rows[i]) as Obj
    const at = `${name} 第 ${i + 1} 行`
    const hasTop = 'top_ret' in r
    const hasUniv = 'univ_ret' in r
    if (hasTop !== hasUniv) return { kind: 'bad', error: `${at}两腿只写了一条` }
    if (!hasTop) return { kind: 'none', why: `${r.month} 起为旧档，只有超额没有两腿` }
    const top = num(r.top_ret)
    const univ = num(r.univ_ret)
    const ret = num(r.ret)
    if (top == null || univ == null || ret == null) return { kind: 'bad', error: `${at}两腿收益缺失或非数` }
    if (top <= -1 || univ <= -1) return { kind: 'bad', error: `${at}两腿收益不应不高于 −100%` }
    if (Math.abs(top - univ - ret) > TOL) return { kind: 'bad', error: `${at}两腿之差与原超额 ret 不符` }
    legs.push({ month: String(r.month), top, univ })
  }
  if (legs[0].month !== '2026-12') return { kind: 'none', why: `首月是 ${legs[0].month}，缺 2026-12，无法以 ${BASE_MONTH} 月末为基点` }
  return { kind: 'legs', legs }
}

function compound(legs: Leg[]): Point[] {
  const pts: Point[] = [{ date: BASE_DATE, nav: 1, benchmark: 1 }]
  let nav = 1
  let bench = 1
  for (const l of legs) {
    nav *= 1 + l.top
    bench *= 1 + l.univ
    pts.push({ date: monthEnd(l.month), nav, benchmark: bench })
  }
  return pts
}

/**
 * 因子前推配对净值。key：factorlab-cn、factorlab-hk；raw 是记账原件。
 * 先走 factors 的校验；无两腿的旧档 restricted。有两腿的候选逐个按自己的股票池复利，
 * 基点 2026-11 月末为 1，默认首个登记候选，其余可比候选放 choices。
 */
export function factorPairs(key: string, raw: unknown, today: string): Forward {
  const base = factors(key, raw, today)
  if (base.mode === 'invalid') return base
  if (base.mode === 'waiting') return {...base,
    note:'调仓期结束后，分别记录前 20% 组合和同期股票池的月收益。两者之差须与原月超额一致，只有超额的旧记录无法还原净值。'}
  const order = ORDER[key]
  if (!order) return { ...base, mode: 'invalid', points: [], error: '只支持 factorlab-cn、factorlab-hk' }
  const fail = (error: string): Forward => ({ ...base, mode: 'invalid', points: [], error })
  const cands = obj(obj(raw)?.candidates) as Obj

  const comparable: { id: string; name: string; metric: string; pts: Point[]; withdrawn: boolean }[] = []
  const skipped: string[] = []
  for (const o of order) {
    const c = obj(cands[o.name]) as Obj
    const res = readLegs(o.name, c.rows)
    if (res.kind === 'bad') return fail(res.error)
    if (res.kind === 'none') {
      skipped.push(`${o.id} ${o.name}：${res.why}`)
      continue
    }
    comparable.push({ ...o, pts: compound(res.legs), withdrawn: c.withdrawn === true })
  }

  const first = order[0]
  if (!comparable.length || comparable[0].name !== first.name) {
    return {
      ...base,
      mode: 'restricted',
      points: [],
      note: `${base.note}${skipped.length ? `。两腿不全：${skipped.join('，')}` : ''}`,
      error: `默认候选 ${first.id} ${first.name} 没有两腿真实月收益，不能出配对净值（旧档只有超额，不能当净值）。${base.error ?? ''}`,
    }
  }

  const label = (c: (typeof comparable)[number]) =>
    `${c.id} ${c.name}：前 20% ${c.metric === 'tmu_cap' ? '市值加权' : '等权'}组合 对 同期入池股票池${c.metric === 'tmu_cap' ? '（市值加权）' : '（等权）'}${c.withdrawn ? '，已触发撤下' : ''}`
  const [def, ...rest] = comparable
  const months = def.pts.length - 1
  const note =
    `配对净值取自记账行新增的两腿：前 20% 组合与同期入池股票池各自的真实月收益，按自己的候选分别逐月复利，` +
    `基点是 2026-11 月末取 1，横轴标日历月末，候选之间不混合。默认显示 ${label(def)}，已记 ${months} 个月。` +
    `局限：两腿是调仓期的毛收益，不含成本与冲击，不是可交易回测。股票池按入池证券，基准随候选口径不同（K1 K2 市值加权，其余等权）。` +
    `只有记账时已写入两腿的月份才有净值，旧行只有超额不能补。前推只作记录，通过与否看 12 月锁箱确认` +
    (skipped.length ? `。未能配对：${skipped.join('，')}` : '') +
    (rest.length ? `。可切换其他候选查看各自的对照` : '')
  return {
    points: def.pts,
    benchmark: `同期入池股票池（${def.metric === 'tmu_cap' ? '市值加权' : '等权'}）`,
    note,
    cadence: base.cadence,
    basis: label(def),
    mode: 'ready',
    ...(rest.length ? { choices: rest.map(c => ({ label: label(c), benchmark: c.metric==='tmu_cap'?'同期入池股票池（市值加权）':'同期入池股票池（等权）', points: c.pts })) } : {}),
  }
}

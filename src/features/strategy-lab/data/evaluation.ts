import { additionalBacktest } from './overview-backtests'
import { gapText } from './grade'
import { OBJECTIVE, pp, type ObjCandidate } from './objective-rescore'
import type { BasketEntry } from './library-baskets'

export function comparisonText(c: ObjCandidate): string {
  const b = c.comparison
  if (!b) return '缺少第二对照，无法判断替换价值'
  const role = b.kind === 'rule' ? '规则对照' : b.kind === 'equalWeight' ? '池内等权'
    : b.kind === 'exposure' ? '同仓位对照' : b.kind === 'market' ? '市场对照' : '原研究对照'
  return `${role} · 对${b.label}，年化 ${pp(b.dR)}、回撤 ${pp(b.dD)} 个百分点，${b.pass ? '过线' : '不过线'}`
}

export type ComparisonFilter = 'both' | 'holdOnly' | 'unknown'

/** 按保留的研究标签筛选，L-117 C2 不因重测的算术结果进入过线名单。 */
export function comparisonGroup(c: ObjCandidate): ComparisonFilter | null {
  if (c.status !== 'pass') return null
  if (!c.comparison) return 'unknown'
  return c.comparison.pass ? 'both' : 'holdOnly'
}

const passed = OBJECTIVE.candidates.map(comparisonGroup)
export const comparisons = {
  both: passed.filter(c => c === 'both').length,
  holdOnly: passed.filter(c => c === 'holdOnly').length,
  unknown: passed.filter(c => c === 'unknown').length,
}

const executionNotes: Record<string, string> = {
  l004: '四只宽基 ETF 独立择时，信号确认后次日开盘成交',
  l098: '3110 对盈富的实盘价格含基金自身摩擦，换境内产品需另算跟踪差异',
  l093: '每月轮换 20 只，停牌需顺延，资金规模和最低佣金会影响净收益',
  l078: '管理期货指数与可交易 ETF 有差异，需同时复核费用和替代产品',
  sellmay: '4 月末减仓、10 月末恢复，月末调回目标比例，需核对 ETF 费用和现金利率',
  l117: '每月冻结四票，缺数据时沿用上月权重，缺月不计入验证期',
  l152: '原方案初始各半，此后不再平衡，空仓资金不计息。模拟方案每年调回比例，两者分开比较',
  v22: '按月末正式档执行，盘中读数不视为已成交',
}

export function evaluation({ rank, obj }: BasketEntry, cn = false) {
  const result = obj ?? additionalBacktest(rank.id, cn)
  const gap = gapText(rank)
  const evidence = rank.evidence
  const decision = rank.hardD || (obj && obj.status !== 'pass') ? '未通过筛选'
    : !obj ? (result ? '补充回测，原评级不变' : '缺少可比回测')
    : obj.comparison?.pass === false ? '未胜过第二对照'
    : gap ? '等待证据'
    : !obj.comparison ? '替换价值待核实'
    : obj.comparison.kind !== 'rule' ? '两项历史比较过线，仍需核对实际替代对象'
    : '两项历史比较过线，需复核执行条件'
  const metrics = [
    ['收益', result ? `年化 ${result.cagr}% 对 ${result.hold.cagr}%（${pp(obj?.dR ?? result.cagr - result.hold.cagr)} 个百分点）` : '无同口径年化'],
    ['风险', result ? `最大回撤 ${result.mdd}% 对 ${result.hold.mdd}%（${pp(obj?.dD ?? Math.abs(result.mdd) - Math.abs(result.hold.mdd))} 个百分点）` : '无同口径最大回撤'],
    ['增量价值', obj ? comparisonText(obj) : '未按统一标准检验第二对照'],
    ['可靠性', rank.hardD ?? gap ?? evidence?.confirmed ?? (evidence?.dsr != null ? `DSR 近似 ${evidence.dsr}，${rank.status}` : rank.status)],
    ['可执行性', `${rank.exec} · ${executionNotes[rank.id] ?? rank.use}`],
  ]
  return { decision, metrics }
}

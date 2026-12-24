import { compareValuation, valuationReliability, type ValuationCore, type ValuationQuote } from './model'

export interface ValuationPresentation {
  headline: string
  positionLabel: string | null
  tone: 'under' | 'over' | 'fair' | 'waiting'
  emphasis: 'strong' | 'muted'
  current: number | null
  priceDate: string | null
  basisLabel: string
  timingLabel: string
  evidenceNote: string | null
}
const fmt = (v: number) => v.toLocaleString('zh-CN', { maximumFractionDigits: 2 })
// Short labels from explicit missing cues only. Generic "未逐家重读"/DCF "桥接未纳入" and
// healthy method reasons never match, so they are never shown as a data error.
const BEFORE_EXTREME: [RegExp, string][] = [
  [/币种.*(桥接|转换|换算)|(桥接|转换|换算).*币种|ADR|ADS|每股.*换算|股份.*(换算|折算)/, '币种或股数换算待核对'],
  [/冲突|相差/, '几份盈利预测对不上'],
  [/撤回/, '原来的算法已作废'],
  [/不为正/, '利润不是正数，算不了'],
  [/分部价值|少数股东/, '子公司部分还没算清'],
  [/倍数(缺|非单调|不是)/, '该按几倍估价还没定'],
]
const AFTER_EXTREME: [RegExp, string][] = [[/预测财年|预测年度|未绑定/, '用哪年的利润还没写明']]
function evidenceNote(record: ValuationCore): string | null {
  const hit = (cues: [RegExp, string][]) => cues.find(([p]) => record.missing.some(t => p.test(t)))?.[1]
  const found = hit(BEFORE_EXTREME) ?? hit(AFTER_EXTREME)
  if (found) return found
  return record.status === 'insufficient' || !record.value ? (record.missing.length ? '关键证据待补' : null) : null
}
export function getValuationPresentation(record: ValuationCore, refreshed?: ValuationQuote): ValuationPresentation {
  const quote = refreshed?.tradability === 'unverified' ? undefined : refreshed
  const c = compareValuation(record, quote)
  const base = { current: c.current, priceDate: c.priceDate, evidenceNote: evidenceNote(record) }
  const v = record.value
  if (!v || record.status === 'insufficient') {
    return { ...base, headline: '还没法估价', positionLabel: null, tone: 'waiting', emphasis: 'muted', basisLabel: '暂无数值估值', timingLabel: '等待证据' }
  }
  const timingLabel = v.kind === 'future' ? `${v.date}目标` : v.kind === 'undated' ? '未定期限' : '基准日估值'
  const basisLabel = `基准 ${fmt(v.base)} ${record.currency} · 区间 ${fmt(v.low)}–${fmt(v.high)}`
  const waiting = (headline: string, note: string | null = base.evidenceNote): ValuationPresentation => (
    { ...base, evidenceNote: note, headline, positionLabel: null, tone: 'waiting', emphasis: 'muted', basisLabel, timingLabel }
  )
  if (c.current === null) return waiting('缺少现价')
  if (v.kind === 'future') {
    // Room vs current price: base / current - 1. Not a statement about today's value.
    const room = Number(((v.base / c.current - 1) * 100).toFixed(1))
    return { ...base, headline: `估到 ${v.date}，${room === 0 ? '和现价差不多' : `比现价${room > 0 ? '高' : '低'} ${Math.abs(room).toFixed(1)}%`}`, positionLabel: null, tone: 'fair', emphasis: 'muted', basisLabel, timingLabel }
  }
  if (!(v.base > 0)) return waiting('基准不可比')
  const reliability = valuationReliability(record, quote)
  if (!reliability.ok) {
    return waiting('估值待核', reliability.reasons[0]?.short ?? null)
  }
  // undated：金额仅展示，不称情景偏高低、不高亮区间位置
  if (v.kind === 'undated') {
    return { ...base, headline: '粗略估价，没写到哪年', positionLabel: null, tone: 'fair', emphasis: 'muted', basisLabel, timingLabel }
  }
  // Discount/premium denominator is base: current / base - 1.
  const ratio = c.current / v.base
  const pct = Number(((ratio - 1) * 100).toFixed(1))
  const positionLabel = c.position === 'below' ? '低于区间' : c.position === 'above' ? '高于区间' : c.position === 'within' ? '区间内' : null
  const emphasis = c.position === 'within' || pct === 0 ? 'muted' : 'strong'
  if (pct === 0) return { ...base, headline: '接近基准', positionLabel, tone: 'fair', emphasis, basisLabel, timingLabel }
  const under = pct < 0
  const word = under ? '低估' : '高估'
  return { ...base, headline: `${word} ${Math.abs(pct).toFixed(1)}%`, positionLabel, tone: under ? 'under' : 'over', emphasis, basisLabel, timingLabel }
}

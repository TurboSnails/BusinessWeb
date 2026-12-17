import { METRICS, OPS, WINDOWS, metricsFor, isPercent, type Fact, type Metric, type Target } from './reportTypes'
import { validDay, type Subject } from './types'

export const CURRENCIES = ['CNY','HKD','USD','EUR','CAD','DKK','BRL','JPY','GBP','CHF','INR','TWD','KRW','AUD','SGD']

export function validPeriod(window: Target['window'], period: string) {
  if (window === 'annual') return /^(19|20)\d{2}$/.test(period)
  return validDay(period) || (window === 'event' && /^FY(19|20)\d{2}Q[1-4]$/.test(period))
}

export function validGoal(t: Target) {
  if (!Object.hasOwn(WINDOWS,t.window) || !Object.hasOwn(OPS,t.op) || !metricsFor(t.window).includes(t.metric)) return false
  if (!Number.isFinite(t.threshold) || Math.abs(t.threshold)>1e10 || !validPeriod(t.window,t.period)) return false
  if (isPercent(t.metric)) return t.unit === '%'
  return CURRENCIES.some(c => t.unit === (t.metric === 'eps' ? c : '亿'+c))
}

export function targetLabel(t:Target) {
  return [t.period, WINDOWS[t.window], METRICS[t.metric], OPS[t.op], displayAmount(t.threshold,t.unit)].join(' ')
}

// 只识别独立、完整的一行。把证伪条件的比较符反转，统一显示“假设成立需满足”的方向。
export function writtenTargets(subject:Subject): Target[] {
  const { decision } = subject
  const goals: Target[] = []
  for (const field of ['why','wrong'] as const) {
    for (const line of decision[field].split('\n')) {
      if (/\d\s+\d/.test(line)) continue
      const match = line.trim().replace(/\s+/g,'').match(/^(?:财报目标[：:])?(\d{4})(?:年报|财年)(营收同比|净利润同比|净利率)(≥|≤|>=|<=|>|<|至少|低于|高于|不超过)(-?\d+(?:\.\d+)?)%[。]?$/)
      if (!match) continue
      const [,period,label,symbol,threshold] = match
      const metric: Metric = label==='营收同比'?'revenueGrowth':label==='净利润同比'?'profitGrowth':'margin'
      const op = ['≥','>=','至少'].includes(symbol)?'ge':['≤','<=','不超过'].includes(symbol)?'le':['>','高于'].includes(symbol)?'gt':'lt'
      const opposite = { ge:'lt', le:'gt', gt:'le', lt:'ge' } as const
      const t: Target = {subject, createdAt:decision.at, window:'annual', period, metric, op:field==='why'?op:opposite[op], threshold:Number(threshold), unit:'%'}
      if (validGoal(t) && !goals.some(g=>targetLabel(g)===targetLabel(t))) goals.push(t)
    }
  }
  return goals
}

export type Check = { state:'met'|'miss'|'waiting'|'retro'; reason:string; fact?:Fact }

export function checkTarget(t:Target, facts:Fact[], today:string):Check {
  const waiting = (reason:string):Check => ({state:'waiting',reason})
  const matches = facts.filter(f=> f.window===t.window && f.metric===t.metric &&
    (f.period===t.period || (t.window==='event' && f.end===t.period)))
  if (!matches.length) return waiting('暂未找到这个报告期的可核实数据')
  if (matches.length!==1) return waiting('同一期有多条结果，需核实')
  const fact = matches[0]
  if (t.unit!==fact.unit) return waiting('单位不一致，披露值为 '+fact.unit)
  if (!Number.isFinite(fact.value) || !validDay(fact.asOf) || fact.asOf>today) return waiting('数值或观测日待核')
  // 无独立发布日期时用期末作保守边界，永远不拿抓取日代替披露日。
  const boundary = fact.window==='event' ? fact.disclosed : fact.end
  if (!boundary || !validDay(boundary) || boundary>fact.asOf) return waiting('缺少可靠的时点')
  const setAt = new Date(t.createdAt)
  if (!Number.isFinite(setAt.getTime())) return waiting('设定日期不明')
  // 同日没有披露时刻，按证券所属市场的日期排除。
  const day = setAt.toLocaleDateString('en-CA',{timeZone:['hk','cn'].includes(t.subject.market)?'Asia/Shanghai':'America/New_York'})
  if (boundary<=day) return {state:'retro', fact, reason:fact.window==='event'?'目标在披露当日或之后设定':'缺少披露日，目标未早于期末'}
  // 消去浮点运算在等号边界的尾差，不用展示舍入后的数字判定。
  const equal = Math.abs(fact.value-t.threshold)<=Number.EPSILON*8*Math.max(1,Math.abs(fact.value),Math.abs(t.threshold))
  const met = equal ? t.op==='ge'||t.op==='le' : t.op==='ge'||t.op==='gt' ? fact.value>t.threshold : fact.value<t.threshold
  return {state:met?'met':'miss',fact,reason:fact.window==='event'?'目标早于披露日':'目标早于报告期末'}
}

export const CHECK_LABEL = {met:'达到目标',miss:'未达目标',waiting:'等待核实',retro:'仅供回看'}
export function displayAmount(value:number,unit:string) {
  if (unit==='%') return value+'%'
  if (unit.startsWith('亿')) return value+' 亿 '+unit.slice(1)
  return value+' '+unit
}

export function factText(f:Fact,threshold?:number) {
  const rounded = Number(f.value.toFixed(f.unit==='%'?2:4))
  // 不让舍入把一个跨过门槛的数显示成正好相等。
  const near = threshold!==undefined && Math.sign(rounded-threshold)!==Math.sign(f.value-threshold)
  const value = near || (rounded===0 && f.value!==0) ? Number(f.value.toPrecision(14)) : rounded
  return [f.period,WINDOWS[f.window],METRICS[f.metric],displayAmount(value,f.unit)].join(' ')
}

export function evidenceText(t:Target, result:Check) {
  const f = result.fact
  if (!f) return ''
  return [targetLabel(t), CHECK_LABEL[result.state], '实际 '+factText(f,t.threshold), f.disclosed && '披露 '+f.disclosed,
    f.end && '期末 '+f.end, '数据截至 '+f.asOf, f.source, f.note].filter(Boolean).join('。')
}

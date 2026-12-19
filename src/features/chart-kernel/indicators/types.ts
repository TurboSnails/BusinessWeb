// 统一 K 线指标库的契约（design 第 4.1 节）。纯类型，没有运行时代码。

export type IndicatorKey = 'sma' | 'ema' | 'boll' | 'macd' | 'rsi' | 'kdj' | 'atr' | 'obv' | 'vwap' | 'vol'
export type Placement = 'overlay' | 'pane'

/** 按时间升序的一根 K 线；t 为秒级 Unix 时间 */
export interface KBar { t: number; o: number; h: number; l: number; c: number; v: number }

export type ParamValue = number | number[]
export type IndicatorParams = Record<string, ParamValue>

/** 输出与输入等长；不足窗口的位置为 null */
export type Series = (number | null)[]

/** 计算时的附加上下文：VWAP 要按交易所当地日期分段 */
export interface ComputeContext {
  /** 秒级时间 → 交易所当地日期 YYYY-MM-DD；不给时按 UTC 日期 */
  dayKey?: (t: number) => string
}

export interface IndicatorLine {
  id: string
  label: string
  colorToken: string
  style?: 'line' | 'histogram'
}

export interface IndicatorDef {
  key: IndicatorKey
  /** 网址 `ind` 里的写法（均线组写 `ma`，其余同 key） */
  urlKey: string
  /** 中文名，例：布林带 */
  label: string
  /** 面板与读数栏里的简称，例：BOLL */
  short: string
  placement: Placement
  /** 参数顺序即网址里的位置顺序；均线组只有一个数组参数 periods */
  paramOrder: string[]
  defaults: IndicatorParams
  /** 数组参数按每个元素夹取；均线组最多 6 个周期 */
  limits: Record<string, [number, number]>
  /** 只允许整数的参数（BOLL 的 k 可为小数） */
  integer: string[]
  /** 只在分钟周期提供（VWAP） */
  intradayOnly?: boolean
  /** 需要成交量；整段无量时不画，提示「该标的无成交量数据」 */
  needsVolume?: boolean
  compute(bars: readonly KBar[], params: IndicatorParams, ctx?: ComputeContext): Record<string, Series>
  /** 副图纵轴：固定区间（至少包含该区间，越界的值照常显示，不裁剪）或自动 */
  scale: { mode: 'auto' } | { mode: 'fixed'; min: number; max: number }
  /** 基准线（如 0、30 / 70） */
  guides: number[]
  /** 均线组每个周期一条线，线由 linesFor 按参数展开 */
  lines: IndicatorLine[]
  /** 口径说明（指标说明里展示） */
  note: string
}

/** 一个指标实例：面板上的一项，网址 `ind` 里的一段 */
export interface IndicatorInstance { key: IndicatorKey; params: IndicatorParams }

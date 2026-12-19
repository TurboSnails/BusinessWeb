// 新展示入口按市场的来源许可开关（design 第 1.1 节）。
// 图表行情来源：美股 Yahoo（页面展示不允许），A 股、港股腾讯（未确认）。所以新入口（独立页 /invest/chart）
// 与叠加比较在对应市场来源过许可门槛前一律关闭，不发上游请求：A 股、港股看 LIC-CHART，美股看 LIC-USQ。
// 只有许可记录（docs/research/data-licensing-<日期>.md）里该市场来源的「页面」为允许时，才由对应任务（CHT-3b）改为 true，
// 并在提交说明里引用许可记录的小节。现有入口内只用已取到的 K 线计算的功能（指标、读数栏、对数、网址状态、全屏）不受此限。

export type ChartMarket = 'us' | 'cn' | 'hk'

export interface NewSurfaceFlags {
  /** 独立图表页 /invest/chart 对该市场取数 */
  standalonePage: boolean
  /** 叠加比较（比较标的会新增上游请求） */
  compare: boolean
}

export const NEW_SURFACE: Readonly<Record<ChartMarket, Readonly<NewSurfaceFlags>>> = Object.freeze({
  us: Object.freeze({ standalonePage: false, compare: false }),
  cn: Object.freeze({ standalonePage: false, compare: false }),
  hk: Object.freeze({ standalonePage: false, compare: false }),
})

export function newSurfaceAllowed(market: ChartMarket, feature: keyof NewSurfaceFlags): boolean {
  return NEW_SURFACE[market]?.[feature] === true
}

/** 叠加比较：主标的与全部比较标的所在市场都已开放才可用 */
export function compareAllowed(markets: readonly ChartMarket[]): boolean {
  return markets.length > 0 && markets.every(m => newSurfaceAllowed(m, 'compare'))
}

export const COMPARE_PENDING_NOTE = '叠加比较待行情数据许可确认后开放'
export const MARKET_PENDING_NOTE = '该市场图表待行情数据许可确认后开放'

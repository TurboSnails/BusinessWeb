/**
 * 全站共用的判断线（2026-12-23 统一）。旧页面和投资分析流程都从这里取数，不要在页面里另写一套。
 * 依据与原来的几种说法见 docs/research/analysis-system-2026-12-23/RESULTS.md 第 4 节。
 * 除溢价线（L-112）外都是经验值，没有检验过。
 */

/** 单只上限：个股账户里最多占多少（%） */
export const ACCOUNT_CAP_PCT = 15
/** 单只上限：全部资产里最多占多少（%） */
export const ASSET_CAP_PCT = 5
/** 同一题材合计到多少（%）就不再加；不强制卖 */
export const THEME_STOP_PCT = 40
/** 认错条件触发、先减半以后，几个交易日内写完复核 */
export const REVIEW_TRADING_DAYS = 10
/** 所有个股新买入等几天 */
export const COOLING_DAYS = 3
/** 场内跨境基金溢价超过多少（%）先不买 */
export const PREMIUM_LINE_PCT = 3

export const SINGLE_CAP = `单只不超过个股账户的 ${ACCOUNT_CAP_PCT}%，也不超过全部资产的 ${ASSET_CAP_PCT}%，取小的`
export const THEME_CAP = `同题材合计到 ${THEME_STOP_PCT}% 就不再加，不强制卖；会因同一件事一起跌的算一个题材`
export const WRONG_EXIT = `认错条件触发就先减一半，${REVIEW_TRADING_DAYS} 个交易日内写完复核；没有新证据推翻它，或到期没写出来，就清掉`
export const NO_PRICE_STOP = '长线没有价格止损，只看经营条件；波段按买入前写好的价格和到期日走'
export const TOO_EXPENSIVE = '太贵只停止加仓，季度并排比较时再决定，不自动卖'
export const PREMIUM_RULE = `场内溢价超过 ${PREMIUM_LINE_PCT}% 先不买，并写一个复核日`
export const COOLING_RULE = `所有个股新买入都等 ${COOLING_DAYS} 天`
export const POSTURE_SCOPE = '只管按月调整的那 40%，不管个股'

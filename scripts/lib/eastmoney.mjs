// 东方财富公开页面接口的固定参数：集中在这一处，东财换参数时只改这里（docs/research/THIRD-PARTY-SOURCE-RISK-2026-12-01.md §三.4）。
// 每天的股池存档脚本（scripts/em-pools-archive.mjs，每日分析工作流第一步）同时是探测：ut 失效时那一步先报 warning。
//
// 仍各自写死的副本（不归本模块的调用方，改动要走各自的流程）：
// - scripts/limitdown-forward-record.mjs（L-087 前推记录，冻结 SPEC 规定的取数方式不改）；
// - server/daily-analysis.mjs、server/daily-backfill.mjs（每日分析生产者）；
// - src/services/api.ts（前端个股行情，另一组 ut）。

/** push2ex（涨停 / 炸板 / 跌停 / 昨日涨停 / 次新股池、盘口异动、板块异动）用的 ut：quote.eastmoney.com/ztb 页面里的固定值 */
export const EM_PUSH2EX_UT = '7eea3edcaed734bea9cbfc24409ed989'

/** 东财行情接口要求的来源页 */
export const EM_REFERER = 'https://quote.eastmoney.com/'
export const EM_HEADERS = { referer: EM_REFERER }

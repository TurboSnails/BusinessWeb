// 信号台账 public/data/signal-ledger-YYYY.json 从这一年开始才有（第一期快照 2026-10-23）。
// 网页按年读取台账时跳过更早的年份：Vercel 对缺失的静态文件返回 index.html 200，白发请求还会在控制台报错。
// 若以后补写了更早年份的台账，同步改这里（ledgerStart.test.ts 会核对 public/data 里实际最早的年份）。
export const LEDGER_FIRST_YEAR = 2026

/** 过滤掉台账起始年之前的年份 */
export const ledgerYearsAvailable = (years: number[]): number[] => years.filter(y => y >= LEDGER_FIRST_YEAR)

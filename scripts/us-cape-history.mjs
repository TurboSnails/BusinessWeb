// 标普 500 周期调整市盈率（CAPE）与此后 10 年实际总回报，供「周期位置」页美股长周期卡使用。
// 输入：仓库内席勒快照 data-raw/sp500-backtest/shiller.csv（date,P,D,E,CPI,GS10；P 为月均价，D、E 为年化股息与盈利）。
// 方法（Campbell & Shiller 1998；Shiller《非理性繁荣》）：
//   CAPE = 实际价格 ÷ 过去 120 个月实际盈利的平均（都按最新 CPI 折算）；需要连续 120 个月盈利，盈利晚几个月公布，所以 CAPE 止于最后一个有盈利的月份。
//   此后 10 年实际总回报：逐月 (P_t + D_t/12) / P_{t−1} 连乘（股息当月再投资），再除以 CPI 涨幅，取年化；需要此后 120 个月都有股息。
// 只描述历史关系，不是预测；窗口逐月重叠，样本并不独立。
// 用法：node scripts/us-cape-history.mjs（席勒快照更新后重跑；scripts/us-cape-history.test.mjs 会检查是否同步）
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

export const SHILLER_CSV = fileURLToPath(new URL('../data-raw/sp500-backtest/shiller.csv', import.meta.url))
export const OUT = fileURLToPath(new URL('../public/data/us-cape-history.json', import.meta.url))
const WINDOW = 120

export function parseShiller(csv) {
  const [header, ...lines] = csv.trim().split(/\r?\n/)
  if (!header.startsWith('date,P,D,E,CPI')) throw new Error('席勒数据表头不匹配')
  const num = s => (s === undefined || s.trim() === '' ? null : Number(s))
  return lines.map(line => {
    const [month, P, D, E, CPI] = line.split(',')
    return { month, P: num(P), D: num(D), E: num(E), CPI: num(CPI) }
  }).filter(r => /^\d{4}-\d{2}$/.test(r.month) && r.P > 0 && r.CPI > 0)
}

/** 返回 [[YYYY-MM, CAPE, 此后 10 年实际年化总回报 | null], …] */
export function capeHistory(rows) {
  const cpiNow = rows[rows.length - 1].CPI
  const out = []
  for (let i = WINDOW - 1; i < rows.length; i++) {
    const win = rows.slice(i - WINDOW + 1, i + 1)
    if (win.some(r => !(r.E > 0))) continue
    const realE = win.reduce((s, r) => s + r.E * cpiNow / r.CPI, 0) / WINDOW
    const cape = rows[i].P * cpiNow / rows[i].CPI / realE
    let fwd = null
    const j = i + WINDOW
    if (j < rows.length) {
      let growth = 1
      for (let k = i + 1; k <= j && growth !== null; k++) growth = rows[k].D === null ? null : growth * (rows[k].P + rows[k].D / 12) / rows[k - 1].P
      if (growth !== null) fwd = Math.pow(growth * rows[i].CPI / rows[j].CPI, 1 / 10) - 1
    }
    out.push([rows[i].month, Number(cape.toFixed(2)), fwd === null ? null : Number(fwd.toFixed(4))])
  }
  return out
}

export function buildCapeFile(csv) {
  const points = capeHistory(parseShiller(csv))
  return {
    schemaVersion: 1,
    source: 'Robert Shiller, ie_data.xls（仓库快照 data-raw/sp500-backtest/shiller.csv）',
    method: 'CAPE = 实际价格 ÷ 过去 120 个月实际盈利平均；此后 10 年回报 = 股息再投资的实际总回报年化（CPI 折算）。Campbell & Shiller (1998)。',
    asOf: points[points.length - 1][0],
    forwardThrough: points.filter(p => p[2] !== null).at(-1)?.[0] ?? null,
    points,
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const file = buildCapeFile(readFileSync(SHILLER_CSV, 'utf8'))
  writeFileSync(OUT, `${JSON.stringify(file)}\n`)
  console.log(`us-cape-history.json：${file.points.length} 个月，CAPE 至 ${file.asOf}，10 年回报至 ${file.forwardThrough}`)
}

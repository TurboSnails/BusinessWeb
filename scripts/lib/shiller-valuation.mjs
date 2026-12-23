// 标普 500 市盈率、CAPE、股息率：multpl.com 连不上时的续接。
// multpl 的历史月表转载自 Shiller 数据；断更后的月份用同一份 Shiller 数据加标普日收盘，按 multpl 月表的形状接上：
//   已走完的月份记一行（市盈率、CAPE 记在 1 日，股息率记在月末），值用当月日收盘均价；没走完的当月只留最新一个收盘日的读数。
// Shiller 的盈利、股息每季度才更新，缺的近月沿用最近一期；沿用太久就报错，不硬算。
import { addDays, isTradingDay } from './trading-calendar.mjs'

export const SHILLER_PAGE = 'https://shillerdata.com/'
/** Shiller ie_data.xls 的公开 CSV 镜像（datasets/s-and-p-500），与官网 Excel 逐行一致，GitHub 上可直接取 */
export const SHILLER_CSV_URL = 'https://raw.githubusercontent.com/datasets/s-and-p-500/main/data/data.csv'
export const VALUATION_KEYS = ['spxPe', 'shillerCape', 'spxDividendYield']

/** 盈利、股息、CAPE 基准行最多沿用几个月 */
export const CARRY_MONTHS = { spxPe: 8, spxDividendYield: 12, shillerCape: 4 }
/**
 * 与已有 multpl 历史重叠处的最大允许偏差；超过说明口径变了，不接。
 * 市盈率放宽到 10%：Shiller 每出一季新盈利，会把上一季之后的月份重新内插，几个月内的旧读数会跟着动。
 */
export const OVERLAP_TOLERANCE = { spxPe: 0.1, shillerCape: 0.03, spxDividendYield: 0.05 }

const HEADER = 'Date,SP500,Dividend,Earnings,Consumer Price Index,Long Interest Rate,Real Price,Real Dividend,Real Earnings,PE10'
const monthOf = day => day.slice(0, 7)
const nextMonth = month => monthOf(addDays(month + '-28', 5))
const lastDay = month => addDays(nextMonth(month) + '-01', -1)
const monthsApart = (from, to) => (Number(to.slice(0, 4)) - Number(from.slice(0, 4))) * 12 + Number(to.slice(5, 7)) - Number(from.slice(5, 7))
const rounded = value => Number(value.toFixed(2))

export function parseShillerCsv(text) {
  const [header, ...lines] = String(text).trim().split(/\r?\n/)
  if (header !== HEADER) throw new Error('Shiller 数据表头不匹配')
  const positive = raw => raw?.trim() && Number(raw) > 0 ? Number(raw) : null
  const rows = lines.map(line => line.split(',')).filter(([day, price]) => /^\d{4}-\d{2}-01$/.test(day) && positive(price))
    .map(cells => ({ month: monthOf(cells[0]), price: positive(cells[1]), dividend: positive(cells[2]), earnings: positive(cells[3]), cape: positive(cells[9]) }))
  if (rows.length < 1200) throw new Error('Shiller 数据行过少')
  return rows
}

/** 已走完且日收盘齐全（最后一个交易日必须有，最多缺一天）的月份 → 当月日收盘均价 */
export function monthlyAverages(closes, from) {
  const byMonth = new Map()
  for (const [day, value] of closes) {
    if (!(value > 0) || monthOf(day) < from) continue
    if (!byMonth.has(monthOf(day))) byMonth.set(monthOf(day), new Map())
    byMonth.get(monthOf(day)).set(day, value)
  }
  const out = new Map()
  for (const [month, days] of byMonth) {
    const sessions = []
    for (let day = month + '-01'; monthOf(day) === month; day = addDays(day, 1)) if (isTradingDay('us', day)) sessions.push(day)
    const present = sessions.filter(day => days.has(day))
    if (!days.has(sessions.at(-1)) || present.length < sessions.length - 1) continue
    out.set(month, present.reduce((sum, day) => sum + days.get(day), 0) / present.length)
  }
  return out
}

/** 每个指标：怎样由价格和 Shiller 的一行算出读数，以及走完的月份记在哪一天 */
const FORMULAS = {
  spxPe: { usable: row => row.earnings, value: (price, row) => price / row.earnings, stamp: month => month + '-01' },
  // 十年平均实际盈利一个月变化很小：按价格从最近一行等比换算
  shillerCape: { usable: row => row.cape, value: (price, row) => row.cape * price / row.price, stamp: month => month + '-01' },
  spxDividendYield: { usable: row => row.dividend, value: (price, row) => row.dividend / price * 100, stamp: lastDay },
}

const isMonthlyRow = day => day.endsWith('-01') || day === lastDay(monthOf(day))

/** 某月走完、有了月度行之后，去掉当月逐日累积的临时读数，免得一天的价格代表整个月 */
export function settleMonths(history) {
  const latest = history.at(-1)?.[0]
  if (!latest) return history
  const settled = new Set(history.filter(([day]) => isMonthlyRow(day)).map(([day]) => monthOf(day)))
  return history.filter(([day]) => monthOf(day) === monthOf(latest) || isMonthlyRow(day) || !settled.has(monthOf(day)))
}

/**
 * 从 from（YYYY-MM，multpl 尚未定稿的第一个月）起重算 key 的读数。
 * previous 为已有历史；from 之前的部分不动，只用来核对口径。返回升序 [[日期, 值]]。
 */
export function extendValuation(key, { rows, closes, previous, from }) {
  const { usable, value, stamp } = FORMULAS[key]
  const known = rows.filter(usable)
  const baseFor = month => known.findLast(row => row.month <= month)
  const settled = previous.filter(([day]) => monthOf(day) < from && isMonthlyRow(day))
  const check = settled.findLast(([day]) => known.some(row => row.month === monthOf(day)))
  if (!check) throw new Error('Shiller 数据与已有历史没有重叠，无法核对口径')
  const checkRow = known.find(row => row.month === monthOf(check[0]))
  const gap = Math.abs(value(checkRow.price, checkRow) / check[1] - 1)
  if (gap > OVERLAP_TOLERANCE[key]) throw new Error(`Shiller 数据与已有历史在 ${monthOf(check[0])} 相差 ${(gap * 100).toFixed(1)}%，不接`)
  const reading = (day, price, date = day) => {
    const row = baseFor(monthOf(day))
    if (!row || monthsApart(row.month, monthOf(day)) > CARRY_MONTHS[key]) throw new Error(`Shiller 数据停在 ${row?.month ?? '未知'}，太旧`)
    return [date, rounded(value(price, row))]
  }
  const recent = closes.filter(([day, price]) => monthOf(day) >= from && price > 0)
  if (!recent.length) throw new Error('标普日收盘没有更新')
  const [latestDay, latestClose] = recent.at(-1)
  const averages = monthlyAverages(recent, from)
  const out = [...averages].map(([month, average]) => reading(month + '-01', average, stamp(month)))
  // 最后一个月还没走完（或缺几天收盘、不能算均价）时用最新收盘；走完了就只留月均那一行，与历史同口径
  if (!averages.has(monthOf(latestDay))) out.push(reading(latestDay, latestClose))
  return out.sort((x, y) => x[0].localeCompare(y[0]))
}

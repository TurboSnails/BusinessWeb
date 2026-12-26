// 规则④：A 股四只 ETF 的信号怎么读。held = 读者勾了「拿着」；模型持仓只说明规则怎么走，不能当成读者手里有没有。
import { addDays, isTradingDay } from '../../../scripts/lib/trading-calendar.mjs'
import { isCalendarDate } from '../../utils/datasetEnvelope'
import { monthDay } from '../../utils/monthDay'

export type BroadSignal = { date: string; side: 'buy' | 'sell' }
export type BroadItem = { code: string; name: string; index: string; date: string; close?: number; holding: boolean; pending: 'buy' | 'sell' | null; lastSignal: BroadSignal | null }
export type BroadFile = { asOf: string; hs300Bull: boolean | null; items: BroadItem[] }

export function broadReading(file?: BroadFile | null): BroadFile | null {
  if (!file || !isCalendarDate(file.asOf) || !Array.isArray(file.items) || !file.items.length ||
    !file.items.every(i => i?.code && i.index && typeof i.holding === 'boolean' && isCalendarDate(i.date)
      && (i.pending === null || i.pending === 'buy' || i.pending === 'sell')
      && (!i.lastSignal || isCalendarDate(i.lastSignal.date)))) return null
  return file
}

/** 跨年时带上年份 */
const md = (date: string, reference = date) => `${date.slice(0, 4) === reference.slice(0, 4) ? '' : date.slice(0, 4) + ' 年 '}${monthDay(date)}`

/** 信号只在指定的一个开盘执行：信号日后第一个 A 股交易日 09:30（北京时间） */
export function broadExecution(item: BroadItem, now = new Date()): { day: string; passed: boolean } | null {
  if (!item.pending) return null
  let day = addDays(item.date, 1)
  while (!isTradingDay('cn', day)) day = addDays(day, 1)
  return { day, passed: now.getTime() >= Date.parse(`${day}T09:30:00+08:00`) }
}

/** 按最新信号，规则该拿着的：已持有且没有卖出信号，或刚出现买入信号 */
export const shouldHold = (i: BroadItem): boolean => (i.holding && i.pending !== 'sell') || i.pending === 'buy'

/**
 * 读者对这一只要做什么。
 * sell：拿着，但规则要卖或已经不拿了；buy：没拿着，买入信号还没过开盘；missed：没赶上那个开盘；其余不用动。
 */
export function broadAction(item: BroadItem, held: boolean, now = new Date()): 'sell' | 'buy' | 'missed' | null {
  if (held) return shouldHold(item) ? null : 'sell'
  if (item.pending !== 'buy') return null
  return broadExecution(item, now)!.passed ? 'missed' : 'buy'
}

/** 哪天动手：过了那个开盘还没卖，就尽快卖，不等下一次信号 */
export function broadWhen(item: BroadItem, now = new Date()): string {
  const run = broadExecution(item, now)
  return run && !run.passed ? `${md(run.day, item.date)}开盘` : '该卖了，还没卖就尽快'
}

export const NOT_HELD_SELL = '信号转弱（没拿着，不用卖）'

/** 每只一句话 */
export function broadLine(item: BroadItem, asOf: string, held: boolean, now = new Date()): string {
  const name = `${item.index}（${item.code}）：`
  const action = broadAction(item, held, now)
  const run = broadExecution(item, now)
  const last = item.lastSignal
  if (action === 'sell') return `${name}${item.pending === 'sell' ? '出现卖出信号' : '规则已经不拿了'}，${broadWhen(item, now)}卖`
  if (action === 'buy') return `${name}${md(asOf)}出现买入信号，${md(run!.day, item.date)}开盘买入`
  if (action === 'missed') return `${name}原定 ${md(run!.day, item.date)}开盘买，等下一份收盘记录`
  if (held) return `${name}继续拿着，出现卖出信号再卖`
  if (item.pending === 'sell') return name + NOT_HELD_SELL
  if (item.holding) return `${name}规则拿着，你没拿。不追，等下一次买入信号${last ? `（上次 ${md(last.date, asOf)}）` : ''}`
  return `${name}没拿着，等牛市里下一次买入信号${last?.side === 'sell' ? `（${md(last.date, asOf)}按信号卖出）` : ''}`
}

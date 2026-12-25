// 每日分析最上面的大白话卡片：只把当天快照里已有的数换个说法。缺的写「没拿到」，不当 0。
import PlainCard, { type PlainRow } from '../../components/PlainCard'
import { tradingDaysBetween } from '../../../scripts/lib/trading-calendar.mjs'
import { monthDay } from '../../utils/monthDay'
import { valueText } from './Panels'
import type { DailySnapshot } from './types'

const row = (id: string, label: string, word: string | null): PlainRow => ({ id, label, word: word ?? '没拿到', tone: word === null ? 'missing' : 'mid' })
const volumeOf = (s: DailySnapshot): number | null => s.sources.some(source => source.id === 'indices' && (source.status === 'ready' || source.status === 'partial')) ? s.metrics.volume : null

/** previous 是归档里更早的那一份；不是紧挨着的交易日、或有一边是盘中数，就不比 */
export function DayCard({ data, previous, history, stale }: { data: DailySnapshot; previous?: DailySnapshot; history: boolean; stale: boolean }): JSX.Element {
  const m = data.metrics, quick = m.upCount === null ? data.quickBreadth : undefined
  const up = quick?.up ?? m.upCount, down = quick?.down ?? m.downCount
  const intraday = data.session === 'intraday'
  const volume = volumeOf(data)
  const before = previous && previous.session !== 'intraday' && tradingDaysBetween('cn', previous.dataDate, data.dataDate) === 1 ? volumeOf(previous) : null
  const diff = intraday || volume === null || before === null ? null : Math.round(volume - before)
  const trend = diff === null || diff === 0 ? '' : `。沪深成交比前一交易日${diff > 0 ? '多' : '少'}`
  const head = up !== null && down !== null ? `${up > down ? '上涨的股票比下跌的多' : up < down ? '下跌的股票比上涨的多' : '涨跌的股票一样多'}${trend}`
    : m.ztCount !== null ? `涨停 ${m.ztCount} 只${m.dtCount === null ? '' : `，跌停 ${m.dtCount} 只`}${trend}`
      : '涨跌家数没拿到'
  const note = !intraday ? (history ? `你在看 ${monthDay(data.dataDate)}的历史记录。` : `这是 ${monthDay(data.dataDate)}收盘的数。`)
    : history ? `这是 ${monthDay(data.dataDate)}盘中记下的数，不是收盘数。`
      : stale ? `这是 ${monthDay(data.dataDate)}盘中记下的数，可能已经变了。` : '现在是盘中，还会变。'
  return <PlainCard testId="daily-plain" title={`${monthDay(data.dataDate)}${intraday ? '盘中' : ''}：${head}`}
    action="不用做什么。这些数只说明这一天热不热闹，不是买卖信号；别看到哪只涨停就去追。"
    rows={[
      row('breadth', '上涨 / 下跌', up === null || down === null ? null : `${up} 家 / ${down} 家${quick ? '（不含北交所）' : ''}`),
      row('limit', '涨停 / 跌停', m.ztCount === null && m.dtCount === null ? null : `${m.ztCount === null ? '没拿到' : `${m.ztCount} 只`} / ${m.dtCount === null ? '没拿到' : `${m.dtCount} 只`}`),
      row('volume', '沪深两市共成交', volume === null ? null : `${valueText(volume)} 亿元`),
      intraday ? { id: 'diff', label: '沪深两市比前一交易日', word: '还没收盘，不比', tone: 'mid' }
        : row('diff', '沪深两市比前一交易日', diff === null ? null : diff === 0 ? '差不多' : `${diff > 0 ? '多' : '少'} ${valueText(Math.abs(diff))} 亿元`),
    ]}
    note={note} />
}

import React, { useMemo, useState } from 'react'
import { Segmented, TableWrap } from '../../components/ui'
import { classifyExits } from './exits'
import { GroupDates, fmtUsd, fmtWeight, rowAction } from './MasterCards'
import { issuerBuckets, normalizeTicker, representativeTicker } from './picks'
import type { HoldingRow, MasterEntry } from './types'
import HoldingName from './HoldingName'
import { useCompanyRefIndex } from './links'

type Group = MasterEntry['group']

const GROUPS: { id: Group; label: string }[] = [
  { id: 'value', label: '价值组' },
  { id: 'macro', label: '宏观组' },
]

type Shared = {
  key: string
  label: string | null
  issuer: string
  holders: { name: string; ticker: string | null; weight: number; quartersHeld: number }[]
  sumWeight: number
}

/** 按发行人（CUSIP 前 6 位）合并：被至少两位持有的股票，纯期权、只有可转债等的记录不算 */
export function sharedHoldings(masters: MasterEntry[]): Shared[] {
  return [...issuerBuckets(masters).entries()]
    .map(([key, rows]): Shared => {
      const byMaster = new Map<string, { name: string; rows: HoldingRow[] }>()
      for (const { master, row } of rows) {
        const current = byMaster.get(master.slug) ?? { name: master.name, rows: [] }
        current.rows.push(row)
        byMaster.set(master.slug, current)
      }
      const holders = [...byMaster.values()].map(({ name, rows: own }) => {
        const top = [...own].sort((a, b) => b.weight - a.weight)[0]
        return {
          name,
          ticker: top.ticker ? normalizeTicker(top.ticker) : null,
          weight: own.reduce((sum, row) => sum + row.weight, 0),
          quartersHeld: Math.max(...own.map(row => row.quartersHeld)),
        }
      })
      return {
        key,
        label: representativeTicker(rows.map(({ row }) => row)),
        issuer: rows[0].row.issuer,
        holders,
        sumWeight: holders.reduce((sum, h) => sum + h.weight, 0),
      }
    })
    .filter(b => b.holders.length >= 2)
    .sort((a, b) => b.holders.length - a.holders.length || b.sumWeight - a.sumWeight)
}

/** 宏观组风向：ETF 先按代码归类，代码缺失时再看发行人名关键字 */
type Category = 'index' | 'gold' | 'cash' | 'longTreasury' | 'other'

const CATEGORY_LABEL: Record<Category, string> = {
  index: '指数类',
  gold: '黄金',
  cash: '短期国债 / 现金类',
  longTreasury: '中长期国债',
  other: '其他期权',
}

const TICKER_CATEGORY: Record<string, Exclude<Category, 'other'>> = Object.fromEntries([
  ...['SPY', 'IVV', 'VOO', 'SPLG', 'QQQ', 'QQQM', 'IWM', 'DIA', 'VTI', 'RSP', 'MDY', 'IJH', 'IJR'].map(t => [t, 'index' as const]),
  ...['GLD', 'IAU', 'GLDM', 'SGOL', 'GDX', 'GDXJ'].map(t => [t, 'gold' as const]),
  ...['BIL', 'SHV', 'SGOV'].map(t => [t, 'cash' as const]),
  ...['TLT', 'IEF', 'GOVT', 'TLH'].map(t => [t, 'longTreasury' as const]),
])

const NAME_RULES: Array<[Exclude<Category, 'other'>, RegExp]> = [
  ['index', /SPDR S&P 500|INVESCO QQQ|ISHARES RUSSELL/i],
  ['gold', /\bGOLD (TR|TRUST|SHARES)\b|GOLD MINERS/i],
  ['cash', /TREASURY BILL|T-BILL|0-3 MONTH|SHORT TREASURY/i],
  ['longTreasury', /TREASURY/i],
]

export function categoryOf(row: { ticker: string | null; issuer: string }): Category {
  if (row.ticker) return TICKER_CATEGORY[normalizeTicker(row.ticker)] ?? 'other'
  return NAME_RULES.find(([, re]) => re.test(row.issuer))?.[0] ?? 'other'
}

const sumOf = (options: HoldingRow['options'] | undefined, kind: 'Put' | 'Call'): number =>
  (options ?? []).filter(o => o.putCall === kind).reduce((sum, o) => sum + o.value, 0)

/** 期权季度增减：本期名义值，与上季同方向比较；没有上季数据时直说 */
function optionChange(row: HoldingRow, kind: 'Put' | 'Call'): string {
  const now = sumOf(row.options, kind)
  if (!row.prevOptions) return now ? `${fmtUsd(now)}（无上季数据）` : '—'
  const prev = sumOf(row.prevOptions, kind)
  if (!now && !prev) return '—'
  if (!prev) return `${fmtUsd(now)}（上季无，新开）`
  if (!now) return `0（上季 ${fmtUsd(prev)}，已平）`
  const diff = now - prev
  return `${fmtUsd(now)}（上季 ${fmtUsd(prev)}，${diff >= 0 ? '+' : '−'}${fmtUsd(Math.abs(diff))}）`
}

type SignalRow = { master: MasterEntry; category: Exclude<Category, 'other'>; row: HoldingRow }
type OtherOptions = { master: MasterEntry; puts: number; calls: number; prevPuts: number; prevCalls: number; count: number; comparable: boolean }
type SignalExit = { master: MasterEntry; category: Exclude<Category, 'other'>; label: string; prevWeight: number; sideLeft: boolean }
type Principal = { master: MasterEntry; count: number; value: number; principal: number }

function macroSignals(masters: MasterEntry[]): { rows: SignalRow[]; exits: SignalExit[]; others: OtherOptions[]; principals: Principal[] } {
  const rows: SignalRow[] = []
  const exits: SignalExit[] = []
  const others: OtherOptions[] = []
  const principals: Principal[] = []
  for (const master of masters) {
    const other: OtherOptions = { master, puts: 0, calls: 0, prevPuts: 0, prevCalls: 0, count: 0, comparable: true }
    const principal: Principal = { master, count: 0, value: 0, principal: 0 }
    for (const row of master.holdings) {
      for (const prn of row.other ?? []) {
        principal.count += 1
        principal.value += prn.value
        principal.principal += prn.principal
      }
      const category = categoryOf(row)
      if (category !== 'other') {
        if (row.shares > 0 || row.options.length || row.prevOptions?.length) rows.push({ master, category, row })
        continue
      }
      if (!row.options.length && !row.prevOptions?.length) continue
      other.count += row.options.length
      other.puts += sumOf(row.options, 'Put')
      other.calls += sumOf(row.options, 'Call')
      if (row.prevOptions) {
        other.prevPuts += sumOf(row.prevOptions, 'Put')
        other.prevCalls += sumOf(row.prevOptions, 'Call')
      } else if (row.options.length) {
        other.comparable = false
      }
    }
    const { cleared, stockGoneSideLeft } = classifyExits(master)
    for (const exit of cleared) {
      const category = categoryOf(exit)
      if (category !== 'other') exits.push({ master, category, label: exit.ticker ?? exit.issuer, prevWeight: exit.prevWeight, sideLeft: false })
    }
    for (const exit of stockGoneSideLeft) {
      const category = categoryOf(exit)
      if (category !== 'other') exits.push({ master, category, label: exit.ticker ?? exit.issuer, prevWeight: exit.prevWeight, sideLeft: true })
    }
    if (other.count || other.prevPuts || other.prevCalls) others.push(other)
    if (principal.count) principals.push(principal)
  }
  const order: Category[] = ['index', 'gold', 'cash', 'longTreasury']
  rows.sort((a, b) => order.indexOf(a.category) - order.indexOf(b.category) || b.row.weight - a.row.weight)
  return { rows, exits, others, principals }
}

function otherText(o: OtherOptions): string {
  const now = `看跌 ${fmtUsd(o.puts)}，看涨 ${fmtUsd(o.calls)}`
  if (!o.comparable) return `${o.master.name}：${o.count} 笔，${now}（部分无上季数据）`
  return `${o.master.name}：${o.count} 笔，${now}（上季看跌 ${fmtUsd(o.prevPuts)}，看涨 ${fmtUsd(o.prevCalls)}）`
}

function MacroSignals({ masters }: { masters: MasterEntry[] }): JSX.Element {
  const refs = useCompanyRefIndex()
  const { rows, exits, others, principals } = useMemo(() => macroSignals(masters), [masters])
  return (
    <div className="mh-signals">
      <h3>宏观组风向：指数、黄金、国债类与期权</h3>
      <p className="mh-lead">ETF 按代码归类（如 SPY、QQQ、IWM 为指数类，GLD、GDX 为黄金，BIL、SGOV 为短期国债，TLT、IEF 为中长期国债），代码缺失时再看发行人名称。期权按标的名义值申报，只能看出方向，看不出他们的净敞口。</p>
      {rows.length ? (
        <TableWrap label="宏观组风向读数" className="mh-table-wrap">
          <table className="ui-table mh-table mh-table--signals">
            <thead>
              <tr>
                <th scope="col">类别</th>
                <th scope="col">大师</th>
                <th scope="col">标的</th>
                <th scope="col" className="mh-num">股票占比</th>
                <th scope="col">股票本季动作</th>
                <th scope="col">看跌期权（季度增减）</th>
                <th scope="col">看涨期权（季度增减）</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ master, category, row }) => (
                <tr key={`${master.slug}:${row.key}`}>
                  <td>{CATEGORY_LABEL[category]}</td>
                  <td>{master.name}</td>
                  <th scope="row"><HoldingName ticker={row.ticker} tickers={row.tickers} issuer={row.issuer} refs={refs} /></th>
                  <td className="mh-num">{row.shares > 0 ? fmtWeight(row.weight) : '—'}</td>
                  <td>{row.shares > 0 ? rowAction(master, row) : '—'}</td>
                  <td>{optionChange(row, 'Put')}</td>
                  <td>{optionChange(row, 'Call')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      ) : <p className="mh-empty">宏观组本期没有指数、黄金或国债类持仓。</p>}
      {exits.filter(e => !e.sideLeft).length > 0 && (
        <p className="mh-changes-line"><strong>本季清仓</strong> {exits.filter(e => !e.sideLeft).map(e => `${e.master.name}：${e.label}（${CATEGORY_LABEL[e.category]}，上期 ${fmtWeight(e.prevWeight)}）`).join('；')}</p>
      )}
      {exits.filter(e => e.sideLeft).length > 0 && (
        <p className="mh-changes-line"><strong>股票已清，仍有期权或可转债</strong> {exits.filter(e => e.sideLeft).map(e => `${e.master.name}：${e.label}（${CATEGORY_LABEL[e.category]}，上期股票 ${fmtWeight(e.prevWeight)}）`).join('；')}</p>
      )}
      {others.length > 0 && (
        <p className="mh-changes-line"><strong>{CATEGORY_LABEL.other}</strong> {others.map(otherText).join('；')}</p>
      )}
      {principals.length > 0 && (
        <p className="mh-changes-line">
          <strong>可转债等本金类</strong>{' '}
          {principals.map(p => `${p.master.name}：${p.count} 笔，市值 ${fmtUsd(p.value)}（本金 ${fmtUsd(p.principal)}）`).join('；')}
          。这类证券按本金申报，不计入股票占比，也不是期权。
        </p>
      )}
    </div>
  )
}

const PREVIEW_ROWS = 20

function holderText(h: Shared['holders'][number], label: string | null): string {
  return `${h.name}${h.ticker && h.ticker !== label ? ` ${h.ticker}` : ''} ${fmtWeight(h.weight)}`
}

/** ② 跨大师汇总：同一家公司（按发行人合并类别股）被几位持有、合计占比、连续持有；宏观组另看风向 */
export default function CrossSummary({ masters, checkedAt, today }: { masters: MasterEntry[]; checkedAt: string; today: string }): JSX.Element {
  const refs = useCompanyRefIndex()
  const [group, setGroup] = useState<Group>('value')
  const [showAll, setShowAll] = useState(false)
  const inGroup = useMemo(() => masters.filter(m => m.group === group && m.status !== 'no-filing'), [masters, group])
  const shared = useMemo(() => sharedHoldings(inGroup), [inGroup])
  const visible = showAll ? shared : shared.slice(0, PREVIEW_ROWS)

  return (
    <>
      <Segmented<Group> label="选择大师组" items={GROUPS} value={group} onChange={id => { setGroup(id); setShowAll(false) }} />
      <GroupDates masters={inGroup} checkedAt={checkedAt} today={today} />
      <p className="mh-lead">
        {group === 'value'
          ? '价值组六位里被至少两位同时持有的公司，同一发行人的不同类别股（如 GOOGL 与 GOOG）合并计算。合计占比是各持有人组合占比相加。'
          : '宏观组六位里被至少两位同时持有的股票，类别股按发行人合并。宏观基金持仓多、换手快，只用来读风向，不进选股排序。'}
      </p>
      {shared.length ? (
        <TableWrap label={`${group === 'value' ? '价值组' : '宏观组'}被多位持有的公司`} className="mh-table-wrap">
          <table className="ui-table mh-table">
            <thead>
              <tr>
                <th scope="col">公司</th>
                <th scope="col" className="mh-num">持有人数</th>
                <th scope="col" className="mh-num">合计占比</th>
                <th scope="col" className="mh-num">最长连续持有</th>
                <th scope="col">各人占比（类别不同时注明代码）</th>
              </tr>
            </thead>
            <tbody>
              {visible.map(item => (
                <tr key={item.key}>
                  <th scope="row"><HoldingName ticker={item.label} tickers={item.holders.map(h => h.ticker)} issuer={item.issuer} refs={refs} /></th>
                  <td className="mh-num">{item.holders.length} 位</td>
                  <td className="mh-num">{fmtWeight(item.sumWeight)}</td>
                  <td className="mh-num">{Math.max(...item.holders.map(h => h.quartersHeld))} 季</td>
                  <td><small className="mh-sub">{item.holders.map(h => holderText(h, item.label)).join('、')}</small></td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      ) : <p className="mh-empty">这一组没有被两位以上同时持有的公司。</p>}
      {shared.length > PREVIEW_ROWS && (
        <button type="button" className="mh-more" onClick={() => setShowAll(v => !v)}>
          {showAll ? `收起，只看前 ${PREVIEW_ROWS} 家` : `显示全部 ${shared.length} 家`}
        </button>
      )}
      {group === 'macro' && <MacroSignals masters={inGroup} />}
    </>
  )
}

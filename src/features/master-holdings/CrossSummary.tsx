import React, { useMemo, useState } from 'react'
import { Segmented, TableWrap } from '../../components/ui'
import { GroupDates, fmtUsd, fmtWeight, rowAction, stockRows } from './MasterCards'
import type { HoldingRow, MasterEntry } from './types'

type Group = MasterEntry['group']

const GROUPS: { id: Group; label: string }[] = [
  { id: 'value', label: '价值组' },
  { id: 'macro', label: '宏观组' },
]

type Shared = {
  label: string
  issuer: string
  holders: { name: string; weight: number; quartersHeld: number }[]
  sumWeight: number
}

const normalizeTicker = (ticker: string): string => ticker.trim().toUpperCase().replace(/[-/]/g, '.')

/** 被至少两位持有的股票（纯期权行不算），按合计占比排序 */
function sharedHoldings(masters: MasterEntry[]): Shared[] {
  const buckets = new Map<string, Shared>()
  for (const master of masters) {
    const seen = new Map<string, { weight: number; quartersHeld: number }>()
    const labels = new Map<string, { label: string; issuer: string }>()
    for (const row of stockRows(master)) {
      const id = row.ticker ? `t:${normalizeTicker(row.ticker)}` : `k:${row.key}`
      const prev = seen.get(id)
      seen.set(id, { weight: (prev?.weight ?? 0) + row.weight, quartersHeld: Math.max(prev?.quartersHeld ?? 0, row.quartersHeld) })
      if (!labels.has(id)) labels.set(id, { label: row.ticker ? normalizeTicker(row.ticker) : row.issuer, issuer: row.issuer })
    }
    for (const [id, value] of seen) {
      const label = labels.get(id)!
      const bucket = buckets.get(id) ?? { ...label, holders: [], sumWeight: 0 }
      bucket.holders.push({ name: master.name, ...value })
      bucket.sumWeight += value.weight
      buckets.set(id, bucket)
    }
  }
  return [...buckets.values()]
    .filter(b => b.holders.length >= 2)
    .sort((a, b) => b.holders.length - a.holders.length || b.sumWeight - a.sumWeight)
}

/** 宏观组风向：按发行人名关键字归类，看指数、黄金、国债类 ETF 与期权的增减 */
type Category = 'index' | 'gold' | 'treasury' | 'other'

const CATEGORY_LABEL: Record<Category, string> = {
  index: '指数类',
  gold: '黄金与金矿',
  treasury: '现金类（国债 ETF）',
  other: '其他期权',
}

const CATEGORY_RULES: Array<[Exclude<Category, 'other'>, RegExp]> = [
  ['index', /SPDR S&P 500|INVESCO QQQ|ISHARES RUSSELL/i],
  ['gold', /\bGOLD\b|MINERS/i],
  ['treasury', /TREASURY/i],
]

export function categoryOf(issuer: string): Category {
  return CATEGORY_RULES.find(([, re]) => re.test(issuer))?.[0] ?? 'other'
}

const optionSum = (row: HoldingRow, kind: 'Put' | 'Call'): number =>
  row.options.filter(o => o.putCall === kind).reduce((sum, o) => sum + o.value, 0)

type SignalRow = { master: MasterEntry; category: Exclude<Category, 'other'>; row: HoldingRow }
type OtherOptions = { master: MasterEntry; puts: number; putCount: number; calls: number; callCount: number }
type SignalExit = { master: MasterEntry; category: Exclude<Category, 'other'>; issuer: string; ticker: string | null; prevWeight: number }

function macroSignals(masters: MasterEntry[]): { rows: SignalRow[]; exits: SignalExit[]; others: OtherOptions[] } {
  const rows: SignalRow[] = []
  const exits: SignalExit[] = []
  const others: OtherOptions[] = []
  for (const master of masters) {
    const other: OtherOptions = { master, puts: 0, putCount: 0, calls: 0, callCount: 0 }
    for (const row of master.holdings) {
      const category = categoryOf(row.issuer)
      if (category !== 'other') { rows.push({ master, category, row }); continue }
      for (const option of row.options) {
        if (option.putCall === 'Put') { other.puts += option.value; other.putCount += 1 } else { other.calls += option.value; other.callCount += 1 }
      }
    }
    for (const exit of master.exits) {
      const category = categoryOf(exit.issuer)
      if (category !== 'other') exits.push({ master, category, issuer: exit.issuer, ticker: exit.ticker, prevWeight: exit.prevWeight })
    }
    if (other.putCount || other.callCount) others.push(other)
  }
  const order: Category[] = ['index', 'gold', 'treasury']
  rows.sort((a, b) => order.indexOf(a.category) - order.indexOf(b.category) || b.row.weight - a.row.weight)
  return { rows, exits, others }
}

function MacroSignals({ masters }: { masters: MasterEntry[] }): JSX.Element {
  const { rows, exits, others } = useMemo(() => macroSignals(masters), [masters])
  return (
    <div className="mh-signals">
      <h3>宏观组风向：指数、黄金、国债类与期权</h3>
      <p className="mh-lead">按发行人名称关键字归类（标普 500、纳指 100、罗素指数 ETF 归指数类；黄金 ETF 与金矿股归黄金；国债 ETF 归现金类）。期权按标的名义值申报，只能看出方向，看不出他们的净敞口。</p>
      {rows.length ? (
        <TableWrap label="宏观组风向读数" className="mh-table-wrap">
          <table className="ui-table mh-table">
            <thead>
              <tr>
                <th scope="col">类别</th>
                <th scope="col">大师</th>
                <th scope="col">标的</th>
                <th scope="col" className="mh-num">股票占比</th>
                <th scope="col">本季动作</th>
                <th scope="col" className="mh-num">看跌期权</th>
                <th scope="col" className="mh-num">看涨期权</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ master, category, row }) => {
                const puts = optionSum(row, 'Put')
                const calls = optionSum(row, 'Call')
                return (
                  <tr key={`${master.slug}:${row.key}`}>
                    <td>{CATEGORY_LABEL[category]}</td>
                    <td>{master.name}</td>
                    <th scope="row"><span className="mh-company"><strong>{row.ticker ?? row.issuer}</strong><small>{row.ticker ? row.issuer : '代码待核'}</small></span></th>
                    <td className="mh-num">{row.shares > 0 ? fmtWeight(row.weight) : '—'}</td>
                    <td>{rowAction(master, row)}</td>
                    <td className="mh-num">{puts ? fmtUsd(puts) : '—'}</td>
                    <td className="mh-num">{calls ? fmtUsd(calls) : '—'}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </TableWrap>
      ) : <p className="mh-empty">宏观组本期没有指数、黄金或国债类持仓。</p>}
      {exits.length > 0 && (
        <p className="mh-changes-line"><strong>本季清仓</strong> {exits.map(e => `${e.master.name}：${e.ticker ?? e.issuer}（${CATEGORY_LABEL[e.category]}，上期 ${fmtWeight(e.prevWeight)}）`).join('；')}</p>
      )}
      {others.length > 0 && (
        <p className="mh-changes-line">
          <strong>{CATEGORY_LABEL.other}</strong>{' '}
          {others.map(o => `${o.master.name}：看跌 ${o.putCount} 笔 ${fmtUsd(o.puts)}，看涨 ${o.callCount} 笔 ${fmtUsd(o.calls)}`).join('；')}
        </p>
      )}
      <p className="mh-lead">期权行只申报本期名义值，没有上一期对比；季度增减只看股票股数。</p>
    </div>
  )
}

const PREVIEW_ROWS = 20

/** ② 跨大师汇总：同一家公司被几位持有、合计占比、连续持有；宏观组另看风向 */
export default function CrossSummary({ masters, checkedAt, today }: { masters: MasterEntry[]; checkedAt: string; today: string }): JSX.Element {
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
          ? '价值组六位里被至少两位同时持有的公司。合计占比是各持有人组合占比相加。'
          : '宏观组六位里被至少两位同时持有的股票。宏观基金持仓多、换手快，只用来读风向，不进选股排序。'}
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
                <th scope="col">各人占比</th>
              </tr>
            </thead>
            <tbody>
              {visible.map(item => (
                <tr key={`${item.label}:${item.issuer}`}>
                  <th scope="row"><span className="mh-company"><strong>{item.label}</strong><small>{item.label === item.issuer ? '代码待核' : item.issuer}</small></span></th>
                  <td className="mh-num">{item.holders.length} 位</td>
                  <td className="mh-num">{fmtWeight(item.sumWeight)}</td>
                  <td className="mh-num">{Math.max(...item.holders.map(h => h.quartersHeld))} 季</td>
                  <td><small className="mh-sub">{item.holders.map(h => `${h.name} ${fmtWeight(h.weight)}`).join('、')}</small></td>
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

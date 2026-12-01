import React, { useState } from 'react'
import { ExternalLink } from 'lucide-react'
import { Link } from 'react-router-dom'
import { EmptyState, LoadError } from '../../components/ui'
import { parseIpo, usdcUrl, useUsdcQuery } from './api'
import { Loading, RefreshButton } from './DataChrome'
import { DataTable, type Col } from './DataTable'
import { formatMarketCap, formatNyTime, nyMonth, stockPath } from './format'
import { PanelGuide } from './PanelGuide'
import type { IpoGroup, IpoRow } from './types'

const GROUPS: { id: IpoGroup; label: string; hint: string }[] = [
  { id: 'upcoming', label: '即将上市', hint: '已公布预计上市日期的项目' },
  { id: 'priced', label: '已定价', hint: '已确定发行价格的项目' },
  { id: 'filed', label: '已递交', hint: '已递交上市申请，日期为递交日' },
  { id: 'withdrawn', label: '已撤回', hint: '已撤回申请，日期为撤回日' },
]

const priceNumber = (price: string | null): number | null => {
  const match = price ? /[\d.]+/.exec(price) : null
  return match ? Number(match[0]) : null
}

const ipoCols = (group: IpoGroup): Col<IpoRow>[] => [
  {
    id: 'symbol', head: '代码 / 公司', sortValue: row => row.symbol ?? row.company,
    render: row => <>{row.symbol ? <Link className="usdc-symbol" to={stockPath(row.symbol)} title="在个股查询中查看">{row.symbol}</Link> : <span className="usdc-dt__nosym">代码待定</span>}
      <small className="usdc-dt__name"><span>{row.company}</span>{row.exchange && <span className="usdc-dt__sub"> · {row.exchange}</span>}</small></>,
  },
  {
    id: 'date', head: group === 'filed' ? '递交日' : group === 'withdrawn' ? '撤回日' : '日期', num: true, sortValue: row => row.date, firstDir: 'asc',
    render: row => <>{row.date ?? '日期待定'}{group === 'withdrawn' && row.filedDate && <small>递交于 {row.filedDate}</small>}</>,
  },
  { id: 'price', head: '发行价格', num: true, hint: '每股发行价，常常是一个区间（如 $14–16），定价后才确定。', sortValue: row => priceNumber(row.price), render: row => (row.price ? (row.price.startsWith('$') ? row.price : `$${row.price}`) : '—') },
  { id: 'shares', head: '发行股数', num: true, hint: '这次准备卖给公众的股票数量。', sortValue: row => row.shares, render: row => (row.shares === null ? '—' : `${new Intl.NumberFormat('zh-CN').format(row.shares)} 股`) },
  { id: 'amount', head: '预计募集金额', num: true, hint: '发行价 × 发行股数，公司这次大约能募到的钱。', sortValue: row => row.amount, render: row => (row.amount === null ? '—' : formatMarketCap(row.amount)) },
]

function IpoTable({ rows, group }: { rows: IpoRow[]; group: IpoGroup }): JSX.Element {
  if (!rows.length) return <p className="usdc-empty-line">这个月暂无记录。</p>
  return <DataTable rows={rows} cols={ipoCols(group)} rowKey={(row, index) => `${row.symbol ?? row.company}-${row.date ?? index}`} pageSize={10}
    caption={GROUPS.find(item => item.id === group)?.label ?? group} defaultOrder="按原站日历顺序" />
}

/** 原站更新时间是英文整句（如 LAST UPDATED: 11/27/2026* - Source: ...），只取出日期给读者 */
export function sourceUpdatedText(value: string | null): string {
  const match = value ? /(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(value) : null
  return match ? `原站标注的更新日期：${match[3]}-${match[1].padStart(2, '0')}-${match[2].padStart(2, '0')}。` : '原站没有提供单独更新时间。'
}

export default function IpoPanel(): JSX.Element {
  const [month, setMonth] = useState(nyMonth)
  const { state, retry } = useUsdcQuery(usdcUrl('usdc-ipo', { month }), parseIpo)
  const original = <a href="https://www.nasdaq.com/market-activity/ipos" target="_blank" rel="noreferrer">Nasdaq 原站<ExternalLink size={13} aria-hidden="true" /></a>
  return <section className="usdc-panel" aria-labelledby="usdc-ipo-title">
    <div className="usdc-panel__head">
      <div><h2 id="usdc-ipo-title">新股上市</h2><p>按月份查看美国上市申请进度；日期以原站日历为准。</p></div>
      <RefreshButton onClick={retry} loading={state.status === 'loading'} />
    </div>
    <PanelGuide
      what="美国新股（IPO）从递交申请、定价到上市的日历，按月份查看。"
      how="「即将上市」是已经排好日期的；「已定价」是发行价已确定的；「已递交」只是刚提交申请，离上市可能还很远。点代码可查上市后的行情。"
      watch="新股上市初期没有历史数据可参考，价格波动通常很大；日期和价格以原站为准。"
      terms={[
        ['IPO', '首次公开发行：公司第一次把股票卖给公众并在交易所上市。'],
        ['定价', '承销商和公司确定最终发行价，一般在上市前一晚。'],
        ['撤回', '公司撤回上市申请，这次暂不上市。'],
      ]}
    />
    <div className="usdc-toolbar">
      <label>选择月份<input type="month" value={month} onChange={event => event.target.value && setMonth(event.target.value)} /></label>
      <span className="usdc-source-link">{original}</span>
    </div>
    {state.status === 'loading' && <Loading label="正在读取新股日历…" />}
    {state.status === 'error' && <><LoadError reason="新股日历暂时取不到，请稍后重试，或到原站查看。" detail={state.error} onRetry={retry} /><p className="usdc-fallback-link">在原站核对：{original}</p></>}
    {state.status === 'ready' && <>
      <p className="usdc-meta">日历月份：{state.data.month}<span>本页取数：{formatNyTime(state.data.fetchedAt)}（纽约时间） · 披露进度不是实时行情</span></p>
      <p className="usdc-source">来源：Nasdaq 公开新股日历。{sourceUpdatedText(state.data.sourceUpdated)}</p>
      {Object.values(state.data.groups).every(rows => rows.length === 0) ? <EmptyState title="这个月暂无新股记录"><p>可换一个月查看，或到 {original} 核对。</p></EmptyState> : <div className="usdc-ipo-groups">
        {GROUPS.map(group => <section key={group.id} className="usdc-ipo-group" aria-labelledby={`usdc-ipo-${group.id}`}>
          <div className="usdc-ipo-group__head"><div><h3 id={`usdc-ipo-${group.id}`}>{group.label}<span>{state.data.groups[group.id].length}</span></h3><p>{group.hint}</p></div></div>
          <IpoTable rows={state.data.groups[group.id]} group={group.id} />
        </section>)}
      </div>}
    </>}
  </section>
}

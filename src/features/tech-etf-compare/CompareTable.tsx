import React, { useMemo, useState } from 'react'
import { Segmented } from '../../components/ui'
import { DataTable, type Col } from '../us-data-center/DataTable'
import { GROUP_LABEL, aumText, pct, pp, signOf, type FundRow, type TechEtfData, type WindowId } from './data'

type TableWindow = '1y' | '3y' | '5y' | '10y' | 'max'
const TABLE_WINDOWS: { id: TableWindow; label: string }[] = [
  { id: '1y', label: '1 年' }, { id: '3y', label: '3 年' }, { id: '5y', label: '5 年' }, { id: '10y', label: '10 年' }, { id: 'max', label: '全部' },
]
const WINDOW_TEXT: Record<TableWindow, string> = { '1y': '近 1 年', '3y': '近 3 年', '5y': '近 5 年', '10y': '近 10 年', max: '成立以来' }

interface Row { fund: FundRow; holdings: TechEtfData['holdings'][string]; overlap: number | null }

const annCell = (w: WindowId) => (row: Row) => {
  const s = row.fund.windows[w]
  return s ? (s.ann ?? s.ret) : null
}

/**
 * 一只基金一行：费率、规模、成立日、各期年化、所选窗口的超额 / 回撤 / 波动 / 夏普、全历史最大回撤、滚动 5 年胜率、持仓集中度与和 QQQ 的重合度。
 * 窗口切换只改「所选窗口」那几列；QQQ 固定在最上面作对照。
 */
export default function CompareTable({ data }: { data: TechEtfData }): JSX.Element {
  const [win, setWin] = useState<TableWindow>('5y')
  const rows: Row[] = data.funds.map(fund => ({ fund, holdings: data.holdings[fund.symbol] ?? null, overlap: data.overlapQqq[fund.symbol] ?? null }))
  const bench = rows.filter(r => r.fund.symbol === data.benchmark)
  const others = rows.filter(r => r.fund.symbol !== data.benchmark)
  const wt = WINDOW_TEXT[win]

  const cols: Col<Row>[] = useMemo(() => {
    const w = (row: Row) => row.fund.windows[win] ?? null
    const ann = (id: WindowId, head: string): Col<Row> => ({
      id: `ann-${id}`, head, num: true, sortValue: annCell(id),
      hint: id === 'max' ? '成立以来年化（各基金成立日不同，不能直接横比；横比看「超额」）' : `${head}年化收益（分红再投资，市价）`,
      render: row => {
        const s = row.fund.windows[id]
        return s ? pct(s.ann ?? s.ret) : <span className="tec-na" title="成立不满这个期限">—</span>
      },
    })
    return [
      {
        id: 'symbol', head: '基金', sortValue: row => row.fund.symbol,
        render: row => <span className="tec-fund">
          <strong>{row.fund.symbol}</strong>
          <small>{row.fund.meta.cn}</small>
        </span>,
      },
      { id: 'group', head: '类别', sortValue: row => row.fund.meta.group, render: row => GROUP_LABEL[row.fund.meta.group] ?? row.fund.meta.group },
      { id: 'fee', head: '费率', num: true, firstDir: 'asc', hint: '年管理费率（净费率）', sortValue: row => row.fund.meta.expenseRatio, render: row => pct(row.fund.meta.expenseRatio, 2) },
      { id: 'aum', head: '规模', num: true, hint: '基金净资产，美元', sortValue: row => row.fund.meta.aum, render: row => aumText(row.fund.meta.aum) },
      { id: 'inception', head: '成立', firstDir: 'asc', sortValue: row => row.fund.meta.inception, render: row => row.fund.meta.inception?.slice(0, 7) ?? '—' },
      { id: 'last', head: '价格日', firstDir: 'desc', hint: '最新一个收盘日', sortValue: row => row.fund.last, render: row => <span data-stale={row.fund.last < data.asOf ? 'true' : undefined}>{row.fund.last.slice(5)}</span> },
      ann('1y', '近1年'), ann('3y', '近3年'), ann('5y', '近5年'), ann('10y', '近10年'), ann('max', '成立以来'),
      {
        id: 'excess', head: `${wt}超额`, num: true, hint: `${wt}基金年化 − 同期 QQQ 年化（百分点）`, className: 'tec-col-win',
        sortValue: row => (row.fund.symbol === data.benchmark ? null : w(row)?.excess),
        render: row => (row.fund.symbol === data.benchmark ? '基准' : pp(w(row)?.excess)),
        cellProps: row => ({ 'data-change': row.fund.symbol === data.benchmark ? undefined : signOf(w(row)?.excess) }),
      },
      {
        id: 'mdd', head: `${wt}最大回撤`, num: true, firstDir: 'desc', hint: `${wt}内逐日收盘从高点到低点的最大跌幅`, className: 'tec-col-win',
        sortValue: row => w(row)?.maxDD, render: row => pct(w(row)?.maxDD, 0),
        cellProps: row => ({ 'data-risk': (w(row)?.maxDD ?? 0) <= -0.25 ? 'over' : undefined }),
      },
      { id: 'vol', head: `${wt}波动`, num: true, firstDir: 'asc', hint: '日收益标准差 × √252', className: 'tec-col-win', sortValue: row => w(row)?.vol, render: row => pct(w(row)?.vol, 0) },
      { id: 'sharpe', head: `${wt}夏普`, num: true, hint: '扣掉 3 个月美国国债收益后的年化收益 ÷ 年化波动', className: 'tec-col-win', sortValue: row => w(row)?.sharpe, render: row => (w(row)?.sharpe ?? null) === null ? '—' : w(row)!.sharpe!.toFixed(2) },
      {
        id: 'fullDD', head: '历史最大回撤', num: true, firstDir: 'desc', hint: '有价格以来逐日收盘的最大跌幅（括号里是低点年份）',
        sortValue: row => row.fund.drawdown?.dd,
        render: row => row.fund.drawdown ? <>{pct(row.fund.drawdown.dd, 0)}<small>{row.fund.drawdown.trough?.slice(0, 4)}</small></> : '—',
        cellProps: row => ({ 'data-risk': (row.fund.drawdown?.dd ?? 0) <= -0.25 ? 'over' : undefined }),
      },
      {
        id: 'roll5', head: '5年滚动胜率', num: true, hint: '按月末滚动的每个 5 年里，跑赢 QQQ 的比例（括号里是中位超额，百分点）',
        sortValue: row => row.fund.rolling['5y']?.winRate,
        render: row => {
          const r = row.fund.rolling['5y']
          return r ? <>{pct(r.winRate, 0)}<small>中位 {pp(r.median)}</small></> : '—'
        },
      },
      { id: 'top10', head: '前十集中度', num: true, hint: '前十大持仓合计权重', sortValue: row => row.holdings?.top10, render: row => pct(row.holdings?.top10, 0) },
      {
        id: 'overlap', head: '与QQQ重合', num: true, hint: '两只基金共同持股的权重各取较小值求和；100% 表示持仓完全一样',
        sortValue: row => (row.fund.symbol === data.benchmark ? null : row.overlap), render: row => (row.fund.symbol === data.benchmark ? '—' : pct(row.overlap, 0)),
      },
    ]
  }, [win, wt, data])

  return <div className="tec-table">
    <div className="tec-table__bar">
      <Segmented label="超额、回撤、波动、夏普的计算区间" value={win} onChange={setWin} items={TABLE_WINDOWS} />
      <p className="tec-note">「{wt}」开头的四列跟着切换；年化列一直显示。红色回撤 = 超过 25%。</p>
    </div>
    <DataTable rows={others} pinned={bench} cols={cols} rowKey={row => row.fund.symbol} caption="科技与成长 ETF 对比表" pageSize={0}
      defaultOrder="按类别排列（基准 QQQ 固定在最上面）" rowClassName={row => (row.fund.symbol === data.benchmark ? 'usdc-benchmark' : undefined)} className="tec-dt" />
  </div>
}

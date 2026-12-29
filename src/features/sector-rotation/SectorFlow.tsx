// 板块轮动 · 资金流向：净流入 / 净流出排行（金额与占成交额百分比）、单板块资金趋势、头部板块近 10 日排名趋势。
// 数据：public/data/kpl-sector-flow.json（收盘后由 scripts/kpl-sector-flow.mjs 生成，口径见该脚本的 lib）。
import React, { useEffect, useMemo, useState } from 'react'
import { Card, EmptyState, LoadError, PageDataFreshness, Segmented, TableWrap } from '../../components/ui'
import MoodChart from '../market-mood/MoodChart'
import { loadDataJson } from '../../utils/dataJson'
import '../../styles/market-mood.css'
import {
  asSectorFlow, cumulative, dayRanks, dayRatio, pctText, rankings, toneOf, windowRows, yiText,
  type FlowKind, type SectorFlowData, type SortKey, type WindowRow,
} from './flowModel'
import { errorText } from '../../utils/errorText'
import PlainCard from '../../components/PlainCard'
import PlainFold from '../../components/PlainFold'

const KIND_ITEMS: Array<{ id: FlowKind; label: string }> = [{ id: 'industry', label: '行业' }, { id: 'concept', label: '概念' }]
const WINDOW_ITEMS = [{ id: '1', label: '当日' }, { id: '5', label: '5 日' }, { id: '10', label: '10 日' }, { id: '20', label: '20 日' }]
const SORT_ITEMS: Array<{ id: SortKey; label: string }> = [{ id: 'net', label: '按金额' }, { id: 'ratio', label: '按占比' }]
const RANGE_ITEMS = [{ id: '20', label: '20 日' }, { id: '60', label: '60 日' }]
const TOP = 15
const MATRIX_TOP = 10
const MATRIX_DAYS = 10

const streakText = (s: number): string => s === 0 ? '—' : `${s > 0 ? '流入' : '流出'} ${Math.abs(s)} 天`

function RankTable({ title, rows, side, oneDay, selected, onSelect }: {
  title: string
  rows: WindowRow[]
  side: 'in' | 'out'
  oneDay: boolean
  selected: string | null
  onSelect(code: string): void
}): JSX.Element {
  const amountHead = side === 'in' ? '净流入' : '净流出'
  return <Card title={title} as="section" flush className="sf-rank">
    {!rows.length ? <p className="sf-empty">区间内没有{side === 'in' ? '净流入' : '净流出'}的板块</p> : (
      <TableWrap label={title} stickyFirst>
        <table className="ui-table sf-table">
          <thead><tr>
            <th scope="col">板块</th><th scope="col">{amountHead}</th><th scope="col">占成交额</th><th scope="col">涨跌幅</th>
            {oneDay ? <><th scope="col">流入 / 流出</th><th scope="col">领涨股</th></> : <th scope="col">流入天数</th>}
            <th scope="col">连续</th>
          </tr></thead>
          <tbody>{rows.map((r, i) => (
            <tr key={r.code} className={r.code === selected ? 'is-selected' : undefined}>
              <th scope="row">
                <button type="button" className="sf-name" onClick={() => onSelect(r.code)} aria-pressed={r.code === selected} title="查看资金趋势">
                  <span className="sf-rankno">{i + 1}</span>{r.name}
                </button>
              </th>
              <td className={`num ${toneOf(r.net)}`}>{yiText(side === 'out' ? -r.net : r.net, false)}</td>
              <td className={`num ${toneOf(r.ratio)}`}>{pctText(r.ratio)}</td>
              <td className={`num ${toneOf(r.pct)}`}>{pctText(r.pct)}</td>
              {oneDay
                ? <><td className="num sf-sub">{r.board.in === null ? '—' : `${r.board.in.toFixed(1)} / ${(r.board.out ?? 0).toFixed(1)}`}</td>
                  <td className="sf-sub">{r.board.leader ? <>{r.board.leader.name} <span className={toneOf(r.board.leader.pct)}>{pctText(r.board.leader.pct)}</span></> : '—'}</td></>
                : <td className="num">{r.inDays}/{r.days}</td>}
              <td className={`sf-sub ${toneOf(r.board.net.at(-1) ?? null)}`}>{streakText(r.streak)}</td>
            </tr>
          ))}</tbody>
        </table>
      </TableWrap>
    )}
  </Card>
}

/** 页顶结论：最新一天哪几个行业钱进得最多。固定看行业、当日、按金额，不随下面的切换变 */
function Verdict({ data }: { data: SectorFlowData }): JSX.Element {
  const top = rankings(windowRows(data.industry, 1, data.dates.length - 1), 'net', 3).inflow
  return (
    <PlainCard testId="sector-flow-plain" date={data.asOf}
      title={top.length ? `钱进得最多的行业是${top[0].name}。` : '这一天没有哪个行业是钱进得多。'}
      action="不用跟着买。钱进得多的板块，之后会不会涨，没有检验过能赚钱。"
      rows={top.map((r, i) => ({ id: `top${i}`, label: `第 ${i + 1} 名 ${r.name}`, word: `多进了 ${yiText(r.net, false)}`, tone: 'mid' as const }))}
      note="「多进了」是按买卖单估出来的，不是真的查到谁在买。" />
  )
}

/** 单元格底色：占比绝对值越大越深，10% 封顶 */
const heat = (ratio: number | null): React.CSSProperties | undefined => {
  if (ratio === null || ratio === 0) return undefined
  const strength = Math.round(Math.min(1, Math.abs(ratio) / 10) * 28) + 4
  return { background: `color-mix(in srgb, var(${ratio > 0 ? '--up' : '--down'}) ${strength}%, transparent)` }
}

export default function SectorFlow(): JSX.Element {
  const [data, setData] = useState<SectorFlowData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [kind, setKind] = useState<FlowKind>('industry')
  const [win, setWin] = useState('1')
  const [sort, setSort] = useState<SortKey>('net')
  const [range, setRange] = useState('20')
  const [selected, setSelected] = useState<string | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    setError(null)
    loadDataJson<unknown>('kpl-sector-flow.json', { signal: controller.signal, fresh: attempt > 0 })
      .then(body => {
        if (controller.signal.aborted) return
        const parsed = asSectorFlow(body)
        if (parsed) setData(parsed)
        else setError('板块资金数据格式不对')
      })
      .catch((e: unknown) => { if (!controller.signal.aborted) setError(errorText(e)) })
    return () => controller.abort()
  }, [attempt])

  const boards = useMemo(() => (data ? data[kind] : []), [data, kind])
  const end = data ? data.dates.length - 1 : 0
  const rows = useMemo(() => windowRows(boards, Number(win), end), [boards, win, end])
  const ranked = useMemo(() => rankings(rows, sort, TOP), [rows, sort])
  // 切换分类后原选中板块不在列表里时，默认看净流入第一名
  const current = boards.find(b => b.code === selected) ?? ranked.inflow[0]?.board ?? boards[0] ?? null

  if (error && !data) return <LoadError reason="板块资金数据现在拿不到。" detail={error} onRetry={() => setAttempt(n => n + 1)} />
  if (!data) return <p className="limitup-note" role="status">正在读取板块资金…</p>
  if (!boards.length) return <EmptyState title="暂无板块资金数据">收盘后采集成功再更新。</EmptyState>

  const winLabel = win === '1' ? `${data.asOf} 当日` : `近 ${win} 个交易日`
  const span = Number(range)
  const from = Math.max(0, data.dates.length - span)
  const dates = data.dates.slice(from)
  const matrixFrom = Math.max(0, data.dates.length - MATRIX_DAYS)
  const matrixDates = data.dates.slice(matrixFrom)
  const ranksByDay = matrixDates.map((_, i) => dayRanks(boards, matrixFrom + i))
  const matrixRows = [
    { label: `${winLabel}净流入前 ${MATRIX_TOP}`, rows: ranked.inflow.slice(0, MATRIX_TOP) },
    { label: `${winLabel}净流出前 ${MATRIX_TOP}`, rows: ranked.outflow.slice(0, MATRIX_TOP) },
  ]
  const cur = current ? windowRows([current], span, end)[0] : null

  return <>
    <Verdict data={data} />
    <PlainFold id="sector-flow-how" note title="这些数怎么算的" plain="钱进钱出是估出来的。">
      <p className="limitup-note">
        净流入 = 流入资金 − 流出资金；占成交额 = 区间净流入 ÷ 区间成交额（新浪「净流入率」口径，按成交单方向估算，不代表能识别的机构资金）。
        行业为证监会行业分类（覆盖约九成以上成交额），概念为新浪概念，同一只股票可属于多个概念，概念合计不等于全市场。
        涨跌幅为成分股等权平均，多日按日复利。点板块名看它的资金趋势。不构成投资建议。
      </p>
    </PlainFold>
    <PageDataFreshness checkedAt={data.generatedAt} dataDates={[data.asOf]} note="每个交易日收盘后更新" />
    <div className="sf-controls">
      <Segmented items={KIND_ITEMS} value={kind} onChange={setKind} label="板块分类" />
      <Segmented items={WINDOW_ITEMS} value={win} onChange={setWin} label="统计区间" />
      <Segmented items={SORT_ITEMS} value={sort} onChange={setSort} label="排序" />
    </div>
    {sort === 'ratio' && <p className="limitup-note">按占比排序时，已去掉区间成交额不到全部板块中位数 20% 的小板块，避免成交稀少的板块占比失真。</p>}
    <div className="sf-grid sector-gap">
      <RankTable title={`净流入排行 · ${winLabel}`} rows={ranked.inflow} side="in" oneDay={win === '1'} selected={current?.code ?? null} onSelect={setSelected} />
      <RankTable title={`净流出排行 · ${winLabel}`} rows={ranked.outflow} side="out" oneDay={win === '1'} selected={current?.code ?? null} onSelect={setSelected} />
    </div>

    {current && cur && <Card title={`资金趋势 · ${current.name}`} as="section" className="sector-gap" actions={
      <label className="sf-pick">板块
        <select value={current.code} onChange={e => setSelected(e.target.value)}>
          {[...boards].sort((a, b) => a.name.localeCompare(b.name, 'zh-CN')).map(b => <option key={b.code} value={b.code}>{b.name}</option>)}
        </select>
      </label>
    }>
      <div className="sf-controls"><Segmented items={RANGE_ITEMS} value={range} onChange={setRange} label="趋势范围" /></div>
      <dl className="sf-stats">
        <div><dt>近 {dates.length} 日净流入</dt><dd className={toneOf(cur.net)}>{yiText(cur.net)}</dd></div>
        <div><dt>占成交额</dt><dd className={toneOf(cur.ratio)}>{pctText(cur.ratio)}</dd></div>
        <div><dt>区间涨跌幅</dt><dd className={toneOf(cur.pct)}>{pctText(cur.pct)}</dd></div>
        <div><dt>净流入天数</dt><dd>{cur.inDays}/{cur.days}</dd></div>
        <div><dt>最新连续</dt><dd className={toneOf(cur.streak)}>{streakText(cur.streak)}</dd></div>
      </dl>
      <h3 className="sf-chart-title">每日净流入（亿元，红为净流入、绿为净流出）</h3>
      <MoodChart kind="bar" colorBy="sign" label={`${current.name}每日净流入`} points={dates.map((d, i) => ({ date: d, value: current.net[from + i] }))} format={v => v.toFixed(0)} tipFormat={v => yiText(v)} />
      <h3 className="sf-chart-title">每日净流入占成交额（%）</h3>
      <MoodChart label={`${current.name}每日净流入占成交额`} points={dates.map((_, i) => ({ date: dates[i], value: dayRatio(current, from + i) }))} format={v => `${v.toFixed(1)}%`} tipFormat={pctText} refs={[{ value: 0, label: '0' }]} />
      <h3 className="sf-chart-title">累计净流入（亿元，从区间第一天起算）</h3>
      <MoodChart label={`${current.name}累计净流入`} points={cumulative(current.net.slice(from)).map((v, i) => ({ date: dates[i], value: v }))} format={v => v.toFixed(0)} tipFormat={v => yiText(v)} refs={[{ value: 0, label: '0' }]} />
    </Card>}

    <Card title={`排名趋势 · 近 ${matrixDates.length} 个交易日`} as="section" flush className="sector-gap" description={`行为当前排行榜上的板块，列为每天的净流入占成交额；下方小字为当天净额与在全部${kind === 'industry' ? '行业' : '概念'}中的净流入名次（第 1 = 当天净流入最多）。颜色越深占比越大。`}>
      <TableWrap label="板块资金排名趋势" stickyFirst>
        <table className="ui-table sf-matrix">
          <thead><tr><th scope="col">板块</th>{matrixDates.map(d => <th key={d} scope="col">{d.slice(5)}</th>)}</tr></thead>
          {matrixRows.map(group => <tbody key={group.label}>
            <tr className="sf-group"><th scope="rowgroup" colSpan={matrixDates.length + 1}>{group.label}</th></tr>
            {group.rows.map(r => <tr key={r.code} className={r.code === current?.code ? 'is-selected' : undefined}>
              <th scope="row"><button type="button" className="sf-name" onClick={() => setSelected(r.code)}>{r.name}</button></th>
              {matrixDates.map((d, i) => {
                const idx = matrixFrom + i
                const ratio = dayRatio(r.board, idx)
                const net = r.board.net[idx]
                return <td key={d} style={heat(ratio)} className="sf-cell">
                  <strong className={toneOf(ratio)}>{pctText(ratio)}</strong>
                  <span className="sf-sub">{net === null ? '—' : `${net > 0 ? '+' : ''}${net.toFixed(1).replace('-', '−')}`} · 第 {ranksByDay[i].get(r.code) ?? '—'}</span>
                </td>
              })}
            </tr>)}
          </tbody>)}
        </table>
      </TableWrap>
    </Card>
    {data.sources.length > 0 && <p className="limitup-note">公开来源：{data.sources.map(s => <React.Fragment key={s.url}><a href={s.url} target="_blank" rel="noreferrer">{s.label ?? s.id ?? s.url}</a>{' '}</React.Fragment>)}</p>}
  </>
}

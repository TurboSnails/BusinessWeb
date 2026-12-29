// 同花顺 · 数据中心（/ths-mood/datacenter）：功能对照同花顺 App 宫格「特色数据」里的列表类入口——打新日历与次新股、限售解禁、
// 重要股东增减持、股权质押与商誉、股票回购、研报评级（东方财富研报中心公开列表）。数据：public/data/ths-tab-datacenter.json（scripts/ths-datacenter.mjs 盘后生成，
// 来源东方财富数据中心公开报表与日 K）。只列客观数值与阈值说明，不做评级，不是买卖建议。
import { aboutYi } from '../../utils/aboutYi'
import { daysBetween } from '../../../scripts/lib/trading-calendar.mjs'
import React, { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import PlainCard, { type PlainRow } from '../../components/PlainCard'
import { monthDay } from '../../utils/monthDay'
import PlainFold from '../../components/PlainFold'
import { Callout, EmptyState, LoadError, Page, PageDataFreshness, Segmented, TableWrap } from '../../components/ui'
import { PageTitle } from '../../components/ui/PageTabs'
import { useUrlTab } from '../../hooks/useUrlTab'
import ThsTabs, { THS_DISCLAIMER } from '../../features/ths-tabs/ThsTabs'
import { asThsDatacenter, fixed, md, METHOD, money, pct, shares, tone, type BuybackRow, type CoveredStock, type HolderRank, type HolderRow, type IpoCal, type LiftRow, type ReportsBlock, type StockReport, type SubNew, type ThsDatacenter as Data } from '../../features/ths-datacenter/model'
import { loadDataJson } from '../../utils/dataJson'
import MoreRows, { PREVIEW_ROWS } from '../../features/ths-plain/MoreRows'
import '../../styles/market-mood.css'
import '../../styles/ths-datacenter.css'


function useData(): { loading: boolean; data: Data | null; error: string | null; retry: () => void } {
  const [state, setState] = useState<{ loading: boolean; data: Data | null; error: string | null }>({ loading: true, data: null, error: null })
  const [attempt, setAttempt] = useState(0)
  const retry = () => { setState({ loading: true, data: null, error: null }); setAttempt(n => n + 1) }
  useEffect(() => {
    const controller = new AbortController()
    loadDataJson<unknown>('ths-tab-datacenter.json', { signal: controller.signal, fresh: attempt > 0 })
      .then((body: unknown) => {
        if (controller.signal.aborted) return
        const data = asThsDatacenter(body)
        if (!data) { setState({ loading: false, data: null, error: '数据文件格式不对' }); return }
        setState({ loading: false, data, error: null })
      })
      .catch((e: unknown) => {
        if (!controller.signal.aborted) {
          setState({ loading: false, data: null, error: e instanceof Error ? e.message : '网络错误' })
        }
      })
    return () => controller.abort()
  }, [attempt])
  return { ...state, retry }
}

/* ---------- 通用表格：首列名称代码吸附，超过几行时可展开 ---------- */
type Col<T> = { key: string; label: string; num?: boolean; render: (r: T) => React.ReactNode; cls?: (r: T) => string }
function DcTable<T extends { code: string; name: string }>({ label, rows, cols, rowKey, empty = '暂无数据' }: {
  label: string
  rows: T[]
  cols: Array<Col<T>>
  rowKey: (r: T, i: number) => string
  empty?: string
}): JSX.Element {
  const [all, setAll] = useState(false)
  if (!rows.length) return <p className="mm-empty">{empty}</p>
  const shown = all ? rows : rows.slice(0, PREVIEW_ROWS)
  return (
    <>
      <TableWrap label={label} stickyFirst>
        <table className="mm-table dc-table">
          <thead>
            <tr>
              <th scope="col">名称</th>
              {cols.map(c => <th key={c.key} scope="col" className={c.num ? 'num' : undefined}>{c.label}</th>)}
            </tr>
          </thead>
          <tbody>
            {shown.map((r, i) => (
              <tr key={rowKey(r, i)}>
                <th scope="row" className="dc-name">{r.name}<small>{r.code}</small></th>
                {cols.map(c => <td key={c.key} className={[c.num ? 'num' : '', c.cls?.(r) ?? ''].join(' ').trim() || undefined}>{c.render(r)}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      {rows.length > PREVIEW_ROWS && (
        <button type="button" className="dc-more" aria-expanded={all} onClick={() => setAll(v => !v)}>{all ? '收起' : `再看 ${rows.length - PREVIEW_ROWS} 条`}</button>
      )}
    </>
  )
}

/* ---------- 顶部总览 ---------- */
function TopPanel({ d }: { d: Data }): JSX.Element {
  const waiting = d.ipo.calendar.filter(r => r.status === '待申购').length
  const s = d.ipo.subNew
  const up = d.lift.upcoming
  const h = d.holders
  const net = holderNet(h)
  const bb = d.buyback
  const planMissing = Math.max(bb.newPlanLowMissing ?? 0, bb.newPlanHighMissing ?? 0)
  return (
    <section className="dc-top" aria-label="数据中心总览">
      <div className="dc-top__cell">
        <span className="dc-top__label">待申购新股</span>
        <strong className="dc-top__value">{waiting}</strong>
        <span className="dc-top__sub">近 30 日以来申购 {d.ipo.calendar.length} 只</span>
      </div>
      <div className="dc-top__cell">
        <span className="dc-top__label">次新股破发率</span>
        <strong className="dc-top__value">{pct(s.brokeRate, false, 1)}</strong>
        <span className="dc-top__sub">{s.brokeCount} / {s.valid} 只 · 累计涨幅中位数 <b className={tone(s.medianCum)}>{pct(s.medianCum)}</b></span>
      </div>
      <div className="dc-top__cell">
        <span className="dc-top__label">未来 30 日解禁市值</span>
        <strong className="dc-top__value">{aboutCap(up.cap)}</strong>
        <span className="dc-top__sub">{up.count} 批次{up.capMissing ? ` · ${up.capMissing} 批没有股价，没算` : ''}</span>
      </div>
      <div className="dc-top__cell">
        <span className="dc-top__label">近 30 日股东增减持（估算）</span>
        <strong className={`dc-top__value ${tone(net)}`}>{money(net, true)}</strong>
        <span className="dc-top__sub"><b className="mm-up">增 {money(h.est?.inc)}</b> / <b className="mm-down">减 {money(h.est?.dec)}</b></span>
      </div>
      <div className="dc-top__cell">
        <span className="dc-top__label">近 30 日回购公告</span>
        <strong className="dc-top__value">{d.buyback.count}</strong>
        <span className="dc-top__sub">新预案 {bb.newPlans} 份 · 计划 {money(bb.newPlanLow)}–{money(bb.newPlanHigh)}{planMissing ? `（${planMissing} 份未披露金额未计）` : ''}</span>
      </div>
    </section>
  )
}

const aboutCap = (yuan: number | null | undefined): string => aboutYi(yuan == null ? null : yuan / 1e8)

/** 近 30 日增减持净额：没公布均价的按收盘价估算。只加有均价的会失真（2026-12-24：187 条卖出里 170 条没有均价）；旧文件没有估算时算不出来 */
const holderNet = (h: Data['holders']): number | null => (h.est?.inc == null || h.est.dec == null ? null : h.est.inc - h.est.dec)

function Summary({ d }: { d: Data }): JSX.Element {
  const up = d.lift.upcoming, s = d.ipo.subNew, net = holderNet(d.holders)
  const peak = up.byDate.reduce<Data['lift']['upcoming']['byDate'][number] | null>((best, x) => (x.cap !== null && (best?.cap == null || x.cap > best.cap) ? x : best), null)
  const waiting = d.ipo.calendar.filter(r => r.status === '待申购').length
  const pledged = d.pledge.counts['50']
  const rows: PlainRow[] = [
    { id: 'peak', label: '解禁最多的一天', word: peak ? `${md(peak.date)}，${money(peak.cap)}元` : '没有', tone: 'mid' },
    { id: 'holders', label: `大股东（${monthDay(d.holders.from)}到 ${monthDay(d.holders.to)}）`, word: net === null ? '金额算不全' : `${net < 0 ? '卖的比买的多' : '买的比卖的多'} ${money(Math.abs(net))}元`, tone: 'mid' },
    { id: 'broke', label: '新股跌破发行价的', word: s.brokeRate === null ? '—' : `${pct(s.brokeRate, false, 1)}（${s.brokeCount} / ${s.valid} 只）`, tone: 'mid' },
    { id: 'ipo', label: '等着申购的新股', word: `${waiting} 只`, tone: 'mid' },
    { id: 'pledge', label: '股份押出去超一半的', word: pledged === undefined ? '—' : `${pledged} 只`, tone: 'mid' },
  ]
  const days = daysBetween(d.asOf, up.to)
  const period = Number.isFinite(days) ? `未来 ${days} 天，` : ''
  const estimate = up.cap === null ? '解禁金额暂时算不出来。'
    : `按 ${monthDay(d.asOf)}收盘价估算。能估价的批次合计${aboutCap(up.cap)}元。`
  const missing = up.capMissing ? `${up.cap === null ? '有' : '另有'} ${up.capMissing} 批缺少股价。` : ''
  return <PlainCard testId="ths-datacenter-summary"
    title={`${period}部分限售股票将可以出售。${estimate}${missing}`}
    action="手里有股票的，先点开「限售解禁」看它在不在名单里，再看质押和商誉。这些都不是买入信号。"
    rows={rows}
    note="质押：股东把股票押出去借钱。大股东没公布成交价的，按收盘价估算。" />
}

/* ---------- 新股与次新 ---------- */
const STATUS_CLS: Record<IpoCal['status'], string> = { 待申购: 'is-wait', 待上市: 'is-pending', 已上市: 'is-listed' }
function IpoCard({ d }: { d: Data }): JSX.Element {
  const [view, setView] = useUrlTab('ipo', ['cal', 'recent', 'sub'] as const, 'cal')
  const [subSort, setSubSort] = useState<'date' | 'cum' | 'broke'>('date')
  const [initialOpen] = useState(() => view !== 'cal') // 只看进页时的网址，之后开合归用户
  const s = d.ipo.subNew
  const subRows = useMemo(() => {
    const rows = [...s.rows]
    if (subSort === 'cum') rows.sort((a, b) => (b.cumPct ?? -Infinity) - (a.cumPct ?? -Infinity))
    if (subSort === 'broke') return rows.filter(r => r.broke).sort((a, b) => (a.cumPct ?? 0) - (b.cumPct ?? 0))
    return rows
  }, [s.rows, subSort])
  const subCols: Array<Col<SubNew>> = [
    { key: 'board', label: '板块', render: r => r.board },
    { key: 'list', label: '上市日', render: r => r.listDate },
    { key: 'price', label: '发行价', num: true, render: r => fixed(r.issuePrice) },
    { key: 'pe', label: '发行市盈率', num: true, render: r => fixed(r.issuePe) },
    { key: 'first', label: '首日涨幅', num: true, render: r => pct(r.firstPct), cls: r => tone(r.firstPct) },
    { key: 'cum', label: '累计涨幅', num: true, render: r => (r.cumPct === null ? '停牌' : pct(r.cumPct)), cls: r => tone(r.cumPct) },
    { key: 'since', label: '首日以来', num: true, render: r => pct(r.sinceFirstPct), cls: r => tone(r.sinceFirstPct) },
    { key: 'days', label: '上市交易日', num: true, render: r => (r.days === null ? '—' : r.days) },
    { key: 'broke', label: '破发', render: r => (r.broke ? <span className="dc-tag is-down">破发</span> : r.broke === false ? '否' : '—') },
  ]
  const waiting = d.ipo.calendar.filter(r => r.status === '待申购').length
  return (
    <PlainFold id="ths-dc-ipo" title="新股与次新" defaultOpen={initialOpen} plain={`${waiting} 只新股等着申购${s.brokeRate === null ? '' : `；上市不久的新股里 ${pct(s.brokeRate, false, 1)} 跌破了发行价`}。`}>
      <Segmented items={[{ id: 'cal', label: '申购日历' }, { id: 'recent', label: '近期上市' }, { id: 'sub', label: '次新股' }]} value={view} onChange={setView} label="新股视图" />
      <p className="mm-method">{view === 'cal' ? '申购日历：申购日、发行价、发行市盈率（股价相当于一年利润的几倍）与行业市盈率、中签率、上市日' : view === 'recent' ? `近 30 日上市的新股（${d.ipo.recent.length} 只）` : `${s.from} 以来上市的次新股 ${s.count} 只`}</p>
      {view === 'cal' && (
        <>
          <DcTable label="新股申购日历" rows={d.ipo.calendar} rowKey={r => r.code} empty="近 30 日没有新股申购"
            cols={[
              { key: 'status', label: '状态', render: r => <span className={`dc-tag ${STATUS_CLS[r.status]}`}>{r.status}</span> },
              { key: 'board', label: '板块', render: r => r.board },
              { key: 'apply', label: '申购日', render: r => r.applyDate },
              { key: 'acode', label: '申购代码', render: r => r.applyCode ?? '—' },
              { key: 'price', label: '发行价', num: true, render: r => fixed(r.issuePrice) },
              { key: 'pe', label: '发行市盈率', num: true, render: r => fixed(r.issuePe) },
              { key: 'ipe', label: '行业市盈率', num: true, render: r => fixed(r.industryPe) },
              { key: 'diff', label: '相对行业', num: true, render: r => pct(r.peDiff, true, 1) },
              { key: 'lot', label: '中签率', num: true, render: r => (r.lotRate === null ? '—' : `${r.lotRate.toFixed(4)}%`) },
              { key: 'ballot', label: '中签公布', render: r => md(r.ballotDate) },
              { key: 'list', label: '上市日', render: r => r.listDate ?? '未定' },
            ]} />
          <p className="mm-method">{METHOD.calendar}</p>
        </>
      )}
      {view === 'recent' && (
        <>
          <DcTable label="近期上市新股表现" rows={d.ipo.recent} rowKey={r => r.code} cols={subCols} empty="近 30 日没有新股上市" />
          <p className="mm-method">{METHOD.subNew}</p>
        </>
      )}
      {view === 'sub' && (
        <>
          <dl className="dc-stats">
            <div><dt>次新股</dt><dd>{s.count} 只</dd></div>
            <div><dt>破发</dt><dd>{s.brokeCount} 只（{pct(s.brokeRate, false, 1)}）</dd></div>
            <div><dt>累计涨幅中位数</dt><dd className={tone(s.medianCum)}>{pct(s.medianCum)}</dd></div>
            <div><dt>首日涨幅中位数</dt><dd className={tone(s.medianFirst)}>{pct(s.medianFirst)}</dd></div>
          </dl>
          <Segmented items={[{ id: 'date', label: '按上市日' }, { id: 'cum', label: '累计涨幅排行' }, { id: 'broke', label: '只看破发' }]} value={subSort} onChange={setSubSort} label="次新股排序" />
          <DcTable label="次新股表现" rows={subRows} rowKey={r => r.code} cols={subCols} empty="没有破发的次新股" />
          <p className="mm-method">{METHOD.subNew}</p>
        </>
      )}
    </PlainFold>
  )
}

/* ---------- 限售解禁 ---------- */
function LiftCard({ d }: { d: Data }): JSX.Element {
  const [view, setView] = useState<'up' | 'past'>('up')
  const [order, setOrder] = useState<'date' | 'cap'>('date')
  const up = d.lift.upcoming, past = d.lift.past
  const base = view === 'up' ? up.rows : past.rows
  const rows = useMemo(() => (order === 'cap' ? [...base].sort((a, b) => (b.cap ?? -1) - (a.cap ?? -1)) : base), [base, order])
  const cols: Array<Col<LiftRow>> = [
    { key: 'date', label: '解禁日', render: r => r.date },
    { key: 'shares', label: '解禁股数', num: true, render: r => shares(r.shares) },
    { key: 'ratio', label: '占流通股', num: true, render: r => pct(r.ratio, false) },
    { key: 'tr', label: '占总股本', num: true, render: r => pct(r.totalRatio, false) },
    { key: 'cap', label: '解禁市值', num: true, render: r => (r.cap === null ? (r.halt ? '停牌' : '没拿到股价') : money(r.cap)) },
    ...(view === 'past' ? [
      { key: 'd1', label: 'T 日', num: true, render: (r: LiftRow) => pct(r.d1), cls: (r: LiftRow) => tone(r.d1) },
      { key: 'd5', label: '5 日', num: true, render: (r: LiftRow) => pct(r.d5), cls: (r: LiftRow) => tone(r.d5) },
    ] : []),
    { key: 'type', label: '限售类型', render: r => <span className="dc-type">{r.type}</span> },
  ]
  return (
    <PlainFold id="ths-dc-lift" title="限售解禁" plain={`解禁是以前不能卖的股票可以卖了。未来 30 天 ${up.count} 批，${up.cap === null ? '金额算不出来' : `共${aboutCap(up.cap)}元`}。`}>
      <Segmented items={[{ id: 'up', label: '未来 30 日' }, { id: 'past', label: '近 30 日已解禁' }]} value={view} onChange={setView} label="解禁区间" />
      <p className="mm-method">{view === 'up' ? `${up.from} 至 ${up.to}：${up.count} 批次，合计${aboutCap(up.cap)}元` : `${past.from} 至 ${past.to}：${past.count} 批次已解禁。T 日指解禁当天。`}</p>
      {view === 'up' && up.byDate.length > 0 && (
        <MoreRows total={up.byDate.length} unit="天">
          <ul className="dc-days" aria-label="按解禁日汇总">
            {up.byDate.map(x => <li key={x.date}><span>{md(x.date)}</span><b>{money(x.cap)}</b><small>{x.count} 批{x.capMissing ? `（${x.capMissing} 批没有股价）` : ''}</small></li>)}
          </ul>
        </MoreRows>
      )}
      {view === 'past' && (
        <dl className="dc-stats">
          <div><dt>T 日涨跌（均值 / 中位数）</dt><dd><span className={tone(past.d1.mean)}>{pct(past.d1.mean)}</span> / <span className={tone(past.d1.median)}>{pct(past.d1.median)}</span></dd><dd className="dc-stats__sub">{past.d1.up} / {past.d1.n} 批上涨</dd></div>
          <div><dt>5 日涨跌（均值 / 中位数）</dt><dd><span className={tone(past.d5.mean)}>{pct(past.d5.mean)}</span> / <span className={tone(past.d5.median)}>{pct(past.d5.median)}</span></dd><dd className="dc-stats__sub">{past.d5.up} / {past.d5.n} 批上涨</dd></div>
        </dl>
      )}
      <Segmented items={[{ id: 'date', label: '按日期' }, { id: 'cap', label: '按解禁市值' }]} value={order} onChange={setOrder} label="解禁排序" />
      <DcTable label={view === 'up' ? '未来 30 日解禁明细' : '近 30 日已解禁明细'} rows={rows} rowKey={(r, i) => `${r.code}-${r.date}-${i}`} cols={cols} empty="区间内没有解禁" />
      <p className="mm-method">{view === 'up' ? METHOD.liftUp : METHOD.liftPast}</p>
    </PlainFold>
  )
}

/* ---------- 股东增减持 ---------- */
function HoldersCard({ d }: { d: Data }): JSX.Element {
  const [view, setView] = useUrlTab('chg', ['list', 'inc', 'dec'] as const, 'list')
  const [dir, setDir] = useState<'all' | '增持' | '减持'>('all')
  const [initialOpen] = useState(() => view !== 'list')
  const h = d.holders
  const list = useMemo(() => (dir === 'all' ? h.rows : h.rows.filter(r => r.dir === dir)), [h.rows, dir])
  const rankCols: Array<Col<HolderRank>> = [
    { key: 'net', label: '净额', num: true, render: r => money(r.net, true), cls: r => tone(r.net) },
    { key: 'inc', label: '增持', num: true, render: r => money(r.inc) },
    { key: 'dec', label: '减持', num: true, render: r => money(Math.abs(r.dec)) },
    { key: 'ratio', label: '股本占比合计', num: true, render: r => pct(r.netRatio, true, 4), cls: r => tone(r.netRatio) },
    { key: 'count', label: '记录', num: true, render: r => `${r.count} 条${r.missing ? `（${r.missing} 条无均价）` : ''}` },
    { key: 'holders', label: '股东数', num: true, render: r => r.holders },
  ]
  return (
    <PlainFold id="ths-dc-holders" title="重要股东增减持" defaultOpen={initialOpen} plain={`大股东买股叫增持、卖股叫减持。近 30 天公告：买 ${h.incCount} 条，卖 ${h.decCount} 条。`}>
      <Segmented items={[{ id: 'list', label: '最新公告' }, { id: 'inc', label: '净增持排行' }, { id: 'dec', label: '净减持排行' }]} value={view} onChange={setView} label="增减持视图" />
      <p className="mm-method">{h.from} 至 {h.to} 公告：增持 {h.incCount} 条、减持 {h.decCount} 条；{h.missing} 条未披露均价</p>
      {view === 'list' && (
        <>
          <Segmented items={[{ id: 'all', label: '全部' }, { id: '增持', label: '增持' }, { id: '减持', label: '减持' }]} value={dir} onChange={setDir} label="增减持方向" />
          <DcTable label="增减持明细" rows={list} rowKey={(r, i) => `${r.code}-${r.holder}-${r.start}-${r.end}-${i}`}
            cols={[
              { key: 'dir', label: '方向', render: (r: HolderRow) => <span className={`dc-tag ${r.dir === '增持' ? 'is-up' : 'is-down'}`}>{r.dir}</span> },
              { key: 'holder', label: '变动方', render: r => <span className="dc-holder">{r.holder}</span> },
              { key: 'shares', label: '变动股数', num: true, render: r => shares(r.shares) },
              { key: 'ratio', label: '占总股本', num: true, render: r => pct(r.ratio, false, 4) },
              { key: 'avg', label: '均价', num: true, render: r => fixed(r.avgPrice) },
              { key: 'amount', label: '金额', num: true, render: r => money(r.amount, true), cls: r => tone(r.amount) },
              { key: 'period', label: '变动期间', render: r => `${md(r.start)}–${md(r.end)}` },
              { key: 'notice', label: '公告日', render: r => md(r.notice) },
              { key: 'way', label: '方式', render: r => r.way ?? '—' },
            ]} />
          <p className="mm-method">{METHOD.holders}</p>
        </>
      )}
      {view !== 'list' && (
        <>
          <DcTable label={view === 'inc' ? '近 30 日净增持排行' : '近 30 日净减持排行'} rows={view === 'inc' ? h.rank.inc : h.rank.dec} rowKey={r => r.code} cols={rankCols} />
          <p className="mm-method">{METHOD.holderRank}</p>
        </>
      )}
    </PlainFold>
  )
}

/* ---------- 质押与商誉 ---------- */
function RiskCard({ d }: { d: Data }): JSX.Element {
  const [view, setView] = useState<'pledge' | 'goodwill'>('pledge')
  const p = d.pledge, g = d.goodwill
  return (
    <PlainFold id="ths-dc-risk" title="股权质押与商誉" plain={`${p.counts['50'] ?? '—'} 只股票有一半以上押出去借钱；${g.counts['100'] ?? '—'} 家公司的商誉（收购时多花的钱）比自家净资产还多。`}>
      <Segmented items={[{ id: 'pledge', label: '质押比例' }, { id: 'goodwill', label: '商誉占净资产' }]} value={view} onChange={setView} label="风险数据" />
      <p className="mm-method">{view === 'pledge' ? `中国结算统计日 ${p.date}，共 ${p.total} 只 A 股有质押` : `报告期 ${g.period}，${g.total} 家披露商誉。净资产是资产减去欠款后剩下的家底。`}</p>
      {view === 'pledge' ? (
        <>
          <dl className="dc-stats">
            <div><dt>质押比例 ≥ 50%</dt><dd>{p.counts['50'] ?? '—'} 只</dd></div>
            <div><dt>质押比例 ≥ 30%</dt><dd>{p.counts['30'] ?? '—'} 只</dd></div>
          </dl>
          <DcTable label="质押比例最高的个股" rows={p.rows} rowKey={r => r.code}
            cols={[
              { key: 'ratio', label: '质押比例', num: true, render: r => pct(r.ratio, false) },
              { key: 'deals', label: '质押笔数', num: true, render: r => (r.deals === null ? '—' : r.deals) },
              { key: 'shares', label: '质押股数', num: true, render: r => shares(r.shares) },
              { key: 'cap', label: '质押市值', num: true, render: r => money(r.cap) },
              { key: 'y1', label: '近一年涨跌', num: true, render: r => pct(r.y1), cls: r => tone(r.y1) },
              { key: 'ind', label: '行业', render: r => r.industry ?? '—' },
            ]} />
          <p className="mm-method">{METHOD.pledge}</p>
        </>
      ) : (
        <>
          <dl className="dc-stats">
            <div><dt>商誉 ≥ 净资产</dt><dd>{g.counts['100'] ?? '—'} 家</dd></div>
            <div><dt>≥ 50%</dt><dd>{g.counts['50'] ?? '—'} 家</dd></div>
            <div><dt>≥ 30%</dt><dd>{g.counts['30'] ?? '—'} 家</dd></div>
            <div><dt>净资产为负（不排行）</dt><dd>{g.negative} 家</dd></div>
          </dl>
          <DcTable label="商誉占净资产比例最高的公司" rows={g.rows} rowKey={r => r.code}
            cols={[
              { key: 'ratio', label: '商誉/净资产', num: true, render: r => pct(r.ratio, false) },
              { key: 'gw', label: '商誉', num: true, render: r => money(r.goodwill) },
              { key: 'eq', label: '净资产', num: true, render: r => money(r.equity) },
              { key: 'ind', label: '行业', render: r => r.industry ?? '—' },
              { key: 'notice', label: '披露日', render: r => r.notice ?? '—' },
            ]} />
          <p className="mm-method">{METHOD.goodwill}</p>
        </>
      )}
    </PlainFold>
  )
}

/* ---------- 回购 ---------- */
const BB_TABS = ['全部', '董事会预案', '股东大会通过', '实施中', '完成实施', '其他'] as const
type BbTab = (typeof BB_TABS)[number]
const BB_MAIN: readonly string[] = ['董事会预案', '股东大会通过', '实施中', '完成实施']
function BuybackCard({ d }: { d: Data }): JSX.Element {
  const [tab, setTab] = useState<BbTab>('全部')
  const b = d.buyback
  const rows = useMemo(() => b.rows.filter(r => tab === '全部' || (tab === '其他' ? !BB_MAIN.includes(r.statusLabel) : r.statusLabel === tab)), [b.rows, tab])
  const countOf = (t: BbTab): number => (t === '全部' ? b.count : t === '其他' ? Object.entries(b.counts).filter(([k]) => !BB_MAIN.includes(k)).reduce((s, [, v]) => s + v, 0) : b.counts[t] ?? 0)
  return (
    <PlainFold id="ths-dc-buyback" title="股票回购" plain={`回购是公司花钱买回自己的股票。近 30 天有 ${b.count} 份回购方案发了新公告。`}>
      <p className="mm-method">{b.from} 至 {b.to} 有新公告的回购方案 {b.count} 份</p>
      <Segmented items={BB_TABS.map(t => ({ id: t, label: `${t} ${countOf(t)}` }))} value={tab} onChange={setTab} label="回购进度" />
      <DcTable label="回购方案与进展" rows={rows} rowKey={(r, i) => `${r.code}-${r.planDate}-${i}`} empty="该状态下暂无"
        cols={[
          { key: 'status', label: '进度', render: (r: BuybackRow) => r.statusLabel },
          { key: 'notice', label: '最新公告', render: r => md(r.notice) },
          { key: 'plan', label: '计划金额', num: true, render: r => (r.low === null && r.high === null ? '—' : `${money(r.low)}–${money(r.high)}`) },
          { key: 'cap', label: '价格上限', num: true, render: r => fixed(r.priceCap) },
          { key: 'amount', label: '已回购', num: true, render: r => money(r.amount) },
          { key: 'progress', label: '进度', num: true, render: r => (r.progressLow === null ? '—' : `${fixed(r.progressLow, 1)}%（${fixed(r.progressHigh, 1)}%）`) },
          { key: 'avg', label: '回购均价', num: true, render: r => fixed(r.avgPrice) },
          { key: 'pd', label: '预案公告', render: r => r.planDate ?? '—' },
        ]} />
      <p className="mm-method">{METHOD.buyback}</p>
    </PlainFold>
  )
}

/* ---------- 研报评级 ---------- */
const CHANGE_CLS: Record<string, string> = { 上调: 'is-up', 下调: 'is-down', 首次: 'is-wait' }
const ChangeTag = ({ c }: { c: StockReport['change'] }): JSX.Element => (c ? <span className={`dc-tag ${CHANGE_CLS[c] ?? ''}`.trim()}>{c}</span> : <span className="dc-muted">未标注</span>)
const aimText = (r: StockReport): string => (r.aimLow === null && r.aimHigh === null ? '—' : r.aimLow === r.aimHigh || r.aimLow === null || r.aimHigh === null ? fixed(r.aimHigh ?? r.aimLow) : `${fixed(r.aimLow)}–${fixed(r.aimHigh)}`)
const upText = (r: StockReport): string => (r.upLow === null && r.upHigh === null ? '—' : r.upLow === r.upHigh || r.upLow === null || r.upHigh === null ? pct(r.upHigh ?? r.upLow, true, 1) : `${pct(r.upLow, true, 1)} ~ ${pct(r.upHigh, true, 1)}`)
function reportCols(withDate: boolean, closeDate: string | null): Array<Col<StockReport>> {
  return [
    ...(withDate ? [{ key: 'date', label: '发布日', render: (r: StockReport) => md(r.date) }] : []),
    { key: 'org', label: '机构', render: r => r.org || '—' },
    { key: 'rating', label: '评级', render: r => (r.rating === null ? '—' : r.sRating && r.sRating !== r.rating ? `${r.rating}（${r.sRating}）` : r.rating) },
    { key: 'change', label: '变动', render: r => <ChangeTag c={r.change} /> },
    { key: 'last', label: '上次评级', render: r => r.last ?? '—' },
    { key: 'aim', label: '目标价', num: true, render: aimText },
    { key: 'close', label: closeDate ? `收盘（${md(closeDate)}）` : '收盘', num: true, render: r => (r.aimLow === null && r.aimHigh === null ? '—' : r.close === null ? '停牌' : fixed(r.close)) },
    { key: 'up', label: '目标价空间', num: true, render: upText, cls: r => tone(r.upHigh ?? r.upLow) },
    { key: 'title', label: '标题', render: r => (r.url ? <a className="dc-title" href={r.url} target="_blank" rel="noreferrer" title={r.title}>{r.title}</a> : <span className="dc-title" title={r.title}>{r.title}</span>) },
  ]
}
function ReportsCard({ r, error }: { r: ReportsBlock | null; error: string | null }): JSX.Element {
  const [view, setView] = useUrlTab('reports', ['day', 'up', 'covered', 'industry'] as const, 'day')
  const [indAll, setIndAll] = useState(false)
  const [initialOpen] = useState(() => view !== 'day')
  if (!r) {
    return (
      <PlainFold id="ths-dc-reports" title="研报评级" plain="这次没拿到研报列表。">
        <EmptyState title="暂无研报评级数据">{error ?? '研报列表本次未取到；其他板块不受影响。'}</EmptyState>
      </PlainFold>
    )
  }
  const c = r.counts
  const coveredCols: Array<Col<CoveredStock>> = [
    { key: 'count', label: '研报篇数', num: true, render: x => x.count },
    { key: 'orgs', label: '机构数', num: true, render: x => x.orgs },
    { key: 'first', label: '首次', num: true, render: x => x.first },
    { key: 'up', label: '上调', num: true, render: x => x.up },
    { key: 'latest', label: '最近一篇', render: x => md(x.latest) },
    { key: 'ind', label: '行业', render: x => x.ind ?? '—' },
  ]
  const inds = indAll ? r.industries : r.industries.slice(0, PREVIEW_ROWS)
  return (
    <PlainFold id="ths-dc-reports" title="研报评级" defaultOpen={initialOpen} plain={`研报是券商写的分析。${md(r.day)} 有 ${r.dayStock} 篇个股研报，是别人的看法，不是买入信号。`}>
      <Segmented items={[{ id: 'day', label: '统计日研报' }, { id: 'up', label: '上调与首次' }, { id: 'covered', label: '覆盖最多' }, { id: 'industry', label: '行业研报' }]} value={view} onChange={setView} label="研报视图" />
      <p className="mm-method">统计日 {r.day}：个股研报 {r.dayStock} 篇、行业研报 {r.dayIndustry} 篇</p>
      <dl className="dc-stats" aria-label="研报统计">
        <div><dt>统计日个股研报</dt><dd>{r.dayStock} 篇</dd><dd className="dc-stats__sub">首次 {c['首次'] ?? 0} · 上调 {c['上调'] ?? 0} · 下调 {c['下调'] ?? 0} · 维持 {c['维持'] ?? 0}{c['未标注'] ? ` · 未标注 ${c['未标注']}` : ''}</dd></div>
        <div><dt>近 7 日 / 近 30 日个股研报</dt><dd>{r.stock7} / {r.stock30} 篇</dd><dd className="dc-stats__sub">{r.w7} / {r.w30} 起</dd></div>
        <div><dt>近 7 日 / 近 30 日行业研报</dt><dd>{r.industry7} / {r.industry30} 篇</dd></div>
      </dl>
      {r.pending && <p className="mm-method">今天（{r.pending.date}）已收录个股研报 {r.pending.stock} 篇、行业研报 {r.pending.industry} 篇，北京时间 18:00 前列表还在增加，未计入以上统计。</p>}
      {r.missingDays.length > 0 && <p className="mm-method">窗口内有 {r.missingDays.length} 天没有取到研报列表（{r.missingDays.slice(0, 5).join('、')}{r.missingDays.length > 5 ? ' 等' : ''}），近 30 日计数只按已取到的天计算。</p>}
      {view === 'day' && (
        <>
          <DcTable label="统计日个股研报" rows={r.rows} rowKey={x => x.id} cols={reportCols(false, r.closeDate)} empty="统计日没有个股研报" />
          <p className="mm-method">{METHOD.reportsDay}</p>
          <p className="mm-method">{METHOD.reportsAim}</p>
        </>
      )}
      {view === 'up' && (
        <>
          <h3 className="dc-sub">评级上调（{r.upgrades.length}）</h3>
          <DcTable label="近 7 日评级上调" rows={r.upgrades} rowKey={x => x.id} cols={reportCols(true, r.closeDate)} empty="近 7 日没有评级上调的研报" />
          <h3 className="dc-sub">首次覆盖（{r.initiations.length}）</h3>
          <DcTable label="近 7 日首次覆盖" rows={r.initiations} rowKey={x => x.id} cols={reportCols(true, r.closeDate)} empty="近 7 日没有首次覆盖的研报" />
          <p className="mm-method">{METHOD.reportsUpgrade}</p>
          <p className="mm-method">{METHOD.reportsAim}</p>
        </>
      )}
      {view === 'covered' && (
        <>
          <DcTable label="近 30 日被覆盖最多的个股" rows={r.covered} rowKey={x => x.code} cols={coveredCols} empty="近 30 日没有个股研报" />
          <p className="mm-method">{METHOD.reportsCovered}</p>
        </>
      )}
      {view === 'industry' && (
        <>
          {r.industries.length ? (
            <TableWrap label="行业研报按行业计数">
              <table className="mm-table dc-table">
                <thead><tr><th scope="col">行业</th><th scope="col" className="num">近 7 日</th><th scope="col" className="num">近 30 日</th></tr></thead>
                <tbody>{inds.map(x => <tr key={x.name}><th scope="row">{x.name}</th><td className="num">{x.n7}</td><td className="num">{x.n30}</td></tr>)}</tbody>
              </table>
            </TableWrap>
          ) : <p className="mm-empty">近 30 日没有行业研报</p>}
          {r.industries.length > PREVIEW_ROWS && <button type="button" className="dc-more" aria-expanded={indAll} onClick={() => setIndAll(v => !v)}>{indAll ? '收起' : `再看 ${r.industries.length - PREVIEW_ROWS} 个行业`}</button>}
          <p className="mm-method">{METHOD.reportsIndustry}</p>
        </>
      )}
      {r.seed && <p className="mm-method">原始日数据从首次运行起每天累积；{r.seed.from} 至 {r.seed.to} 是首次运行时按发布日一次性补取的（同一接口，可能已包含事后补录的研报）。</p>}
    </PlainFold>
  )
}

export default function ThsDatacenter(): JSX.Element {
  const { loading, data, error, retry } = useData()
  return (
    <Page className="mm-page tp-page">
      <PageTitle>同花顺 · 数据中心</PageTitle>
      <ThsTabs />
      <p className="mm-disclaimer">{THS_DISCLAIMER}</p>
      {loading ? <p className="mm-empty" role="status">加载中…</p> : error ? (
        <LoadError reason="数据中心这份读数现在拿不到。" detail={error} onRetry={retry} />
      ) : !data ? (
        <EmptyState title="暂无数据中心数据">收盘后完整采集成功再更新；数据文件缺失、不可用或格式异常时不展示。</EmptyState>
      ) : <Body d={data} />}
    </Page>
  )
}

function Body({ d }: { d: Data }): JSX.Element {
  return (
    <>
      <PageDataFreshness checkedAt={d.generatedAt} dataDates={[d.asOf]} note={`质押统计日 ${d.pledge.date}；商誉报告期 ${d.goodwill.period}；公告类数据截至数据日期${d.reports ? `；研报统计日 ${d.reports.day}` : ''}`} />
      <Summary d={d} />
      <IpoCard d={d} />
      <LiftCard d={d} />
      <HoldersCard d={d} />
      <RiskCard d={d} />
      <BuybackCard d={d} />
      <ReportsCard r={d.reports} error={d.reportsError} />
      <PlainFold id="ths-dc-notes" note title="总数、口径与来源" plain="几个总数、数据从哪里来、怎么算的。">
      <TopPanel d={d} />
      <Callout title="口径与来源">
        <p>{d.note} {METHOD.skip}</p>
        <p>相关页面：<Link to="/market-mood/disclosure">开盘啦 · 财报避雷</Link>（业绩披露、ST 与退市风险、股东人数、大宗交易、机构调研）、<Link to="/market-mood/abnormal">开盘啦 · 异动监管</Link>（停复牌）。</p>
        <p>来源：{d.sources.map((s, i) => <React.Fragment key={s.id}>{i ? '、' : ''}<a href={s.url} target="_blank" rel="noreferrer">{s.label}</a></React.Fragment>)}。</p>
      </Callout>
      </PlainFold>
    </>
  )
}

// 同花顺 · 市场（/ths-mood/market）：对照同花顺「市场」分析页的估值、资金供需、利率与风格模块，公开数据盘后更新。
import { aboutYi } from '../../utils/aboutYi'
import { daysBetween } from '../../../scripts/lib/trading-calendar.mjs'
import React, { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import PlainCard, { type PlainRow } from '../../components/PlainCard'
import { glueNumbers } from '../../utils/plainWrap'
import PlainFold from '../../components/PlainFold'
import { EmptyState, LoadError, Page, Segmented, TableWrap } from '../../components/ui'
import { PageTitle } from '../../components/ui/PageTabs'
import ThsTabs, { THS_DISCLAIMER } from '../../features/ths-tabs/ThsTabs'
import MoodChart from '../../features/market-mood/MoodChart'
import MoreRows from '../../features/ths-plain/MoreRows'
import { METHOD, asThsMarket, fix, pct, signedPct, signedYi, tone, yi, zoneClass, type Overseas, type OverseasItem, type ThsMarketData, type ValRow } from '../../features/ths-market/model'
import { loadDataJson } from '../../utils/dataJson'
import '../../styles/market-mood.css'
import '../../styles/ths-market.css'

const ym = (d: string): string => `${d.slice(2, 4)}/${Number(d.slice(5, 7))}`
const mmd = (m: string): string => `${m.slice(0, 4)} 年 ${Number(m.slice(5, 7))} 月`
/** 某个月实际统计到哪天：当月只到数据日，过去的月份到月末 */
function monthSpan(month: string, asOf: string): string {
  const [y, m] = month.split('-').map(Number)
  const end = asOf.startsWith(month) ? Number(asOf.slice(8, 10)) : new Date(Date.UTC(y, m, 0)).getUTCDate()
  return `${m} 月 1 日到 ${end} 日`
}

/** 周采样历史的经验分位值，用作危险/机会参考线（近似，仅示意）。 */
function quantile(values: number[], q: number): number | null {
  if (values.length < 20) return null
  const s = [...values].sort((a, b) => a - b)
  return s[Math.min(s.length - 1, Math.floor(q * (s.length - 1)))]
}

const short = (name: string): string => name.replace('（整体）', '')
const names = (rows: ValRow[]): string => (rows.length ? rows.map(r => short(r.name)).join('、') : '没有')
/** 分位换成大白话；年数跟表里分区用的口径一致 */
function dearer(r: ValRow): string {
  const years = r.zoneBasis ?? 10
  const p = years === 5 ? r.peP5 : r.peP10
  return p === null ? '历史不够，暂时比不了' : `比 ${years} 年里 ${Math.round(p)}% 的时间贵`
}
const zoneCounts = (rows: ValRow[]) => ({ hot: rows.filter(r => r.zone === '危险'), cold: rows.filter(r => r.zone === '机会'), mid: rows.filter(r => r.zone === '合理') })
const zoneSentence = (rows: ValRow[]): string => {
  const z = zoneCounts(rows)
  if (!z.hot.length && !z.cold.length && !z.mid.length) return '现在还比不出贵不贵'
  return `${z.hot.length} 个很贵，${z.cold.length} 个便宜，${z.mid.length} 个在中间`
}

function Summary({ data }: { data: ThsMarketData }): JSX.Element {
  const z = zoneCounts(data.valuation)
  const { danger, chance } = data.thresholds
  const main = ['000001', '000300'].flatMap(code => data.valuation.filter(r => r.code === code))
  const rows: PlainRow[] = [
    { id: 'hot', label: '很贵的', word: names(z.hot), tone: z.hot.length ? 'bad' : 'mid' },
    { id: 'cold', label: '便宜的', word: names(z.cold), tone: z.cold.length ? 'good' : 'mid' },
    ...main.map(r => ({ id: r.code, label: r.name, word: dearer(r), tone: 'mid' as const })),
  ]
  return <PlainCard testId="ths-market-summary" title={`${data.valuation.length} 个主要指数：${zoneSentence(data.valuation)}`}
    action="这只是跟它自己的过去比贵不贵，不告诉你该买还是该卖，也猜不到明天涨跌。"
    rows={rows}
    note={`贵不贵看市盈率（股价相当于公司一年利润的几倍）。比过去 ${danger}% 以上的时候都贵算「很贵」，只比 ${chance}% 以内的时候贵算「便宜」。`} />
}

function ValuationCard({ data }: { data: ThsMarketData }): JSX.Element {
  const [code, setCode] = useState(data.valuation[0].code)
  const row = data.valuation.find(r => r.code === code) ?? data.valuation[0]
  const refs = useMemo(() => {
    const years = row.zoneBasis ?? 10
    const start = `${Number(data.asOf.slice(0, 4)) - years}${data.asOf.slice(4)}`
    const vals = row.history.filter(p => p[0] > start && p[1] !== null).map(p => p[1] as number)
    const hi = quantile(vals, data.thresholds.danger / 100), lo = quantile(vals, data.thresholds.chance / 100)
    return [...(hi === null ? [] : [{ value: hi, label: `${data.thresholds.danger}% 分位` }]), ...(lo === null ? [] : [{ value: lo, label: `${data.thresholds.chance}% 分位` }])]
  }, [row, data.asOf, data.thresholds])
  const basis = (r: ValRow): string => r.zoneBasis === null ? '' : r.zoneBasis === 5 ? '（按 5 年）' : ''
  return <PlainFold id="ths-market-valuation" title="主要指数估值" plain={`${zoneSentence(data.valuation)}。`}>
    <p className="mm-method">PE 为滚动市盈率（TTM），分区阈值：≥ {data.thresholds.danger}% 危险，≤ {data.thresholds.chance}% 机会。</p>
    <MoreRows total={data.valuation.length} unit="个指数"><TableWrap label="主要指数估值分位" stickyFirst>
      <table className="mm-table tm-table">
        <thead><tr>{['指数', 'PE(TTM)', '5 年分位', '10 年分位', '估值区间', 'PB', '股息率', 'PE 数据起点'].map(h => <th key={h} scope="col">{h}</th>)}</tr></thead>
        <tbody>{data.valuation.map(r => <tr key={r.code}>
          <th scope="row">{r.name}<small>{r.code}{r.source === 'board' ? ' · 板块' : ''}</small></th>
          <td className="num">{fix(r.pe)}</td>
          <td className="num">{pct(r.peP5)}</td>
          <td className="num">{pct(r.peP10)}</td>
          <td>{r.zone ? <span className={zoneClass(r.zone)}>{r.zone}{basis(r)}</span> : '—'}</td>
          <td className="num">{fix(r.pb)}</td>
          <td className="num">{r.dp === null ? '—' : `${fix(r.dp)}%`}</td>
          <td>{r.since ?? '—'}</td>
        </tr>)}</tbody>
      </table>
    </TableWrap></MoreRows>
    <Segmented items={data.valuation.map(r => ({ id: r.code, label: r.name.replace('（整体）', '') }))} value={row.code} onChange={setCode} label="估值曲线指数" />
    <MoodChart label={`${row.name} PE(TTM) 近 10 年周线`} points={row.history.map(([date, value]) => ({ date, value }))} format={v => v.toFixed(2)} refs={refs} tick={ym} />
    <p className="mm-method">参考线为周采样历史的 {data.thresholds.danger}% / {data.thresholds.chance}% 分位值（近似，表中分位按逐日数据计算）。PB 已累积 {row.pbDays} 个交易日{row.pb === null ? '；该指数官网未提供 PB' : ''}。</p>
    <p className="mm-method">{METHOD.valuation(data.thresholds)}</p>
    <p className="mm-method">{METHOD.valuationSource} 沪深300 股债性价比与港美估值位置见 <Link to="/monitor">宏观温度</Link>。</p>
  </PlainFold>
}

function SupplyCard({ data }: { data: ThsMarketData }): JSX.Element {
  const { lift, holder, financing, funds } = data.supply
  const h = holder[holder.length - 1], f = financing[financing.length - 1], n = funds[funds.length - 1]
  const raised = [f.ipo, f.seo, f.cb].every(v => v === null) ? null : (f.ipo ?? 0) + (f.seo ?? 0) + (f.cb ?? 0)
  return <>
    <PlainFold id="ths-market-lift" half title="限售解禁" plain={glueNumbers(`未来 ${daysBetween(data.asOf, lift.to)} 天，原本限售的股票将陆续可以出售。${lift.total === null ? '金额暂时算不出来。' : `按最新收盘价估算，价值${aboutYi(lift.total)}元。`}`)}>
    <h3 className="tm-sub">未来 30 日限售解禁（{lift.from} 至 {lift.to}）合计{aboutYi(lift.total)}元</h3>
    {lift.weeks.length ? <TableWrap label="限售解禁按周汇总">
      <table className="mm-table">
        <thead><tr>{['周', '解禁市值', '涉及公司', '缺价批次'].map(h => <th key={h} scope="col">{h}</th>)}</tr></thead>
        <tbody>{lift.weeks.map(w => <tr key={w.start}><td>{w.start.slice(5)} ~ {w.end.slice(5)}</td><td className="num">{yi(w.amount)}</td><td className="num">{w.stocks}</td><td className="num">{w.unpriced}</td></tr>)}</tbody>
      </table>
    </TableWrap> : <p className="mm-empty">未来 30 日没有解禁批次</p>}
    <p className="mm-method">{METHOD.lift}</p>
    </PlainFold>

    <PlainFold id="ths-market-holder" half title="大股东买卖" plain={h.net === null ? `${monthSpan(h.month, data.asOf)}的金额暂时算不出来。` : `${monthSpan(h.month, data.asOf)}（增持是买、减持是卖）：${h.net < 0 ? '卖的比买的多' : '买的比卖的多'} ${yi(Math.abs(h.net))}元。和近 30 天的数不一样。`}>
    <h3 className="tm-sub">重要股东增减持（月度净额）</h3>
    <div className="tm-duo"><MoodChart label="重要股东增减持月度净额" kind="bar" colorBy="sign" points={holder.map(m => ({ date: `${m.month}-01`, value: m.net }))} format={v => `${v.toFixed(2)} 亿`} tick={ym} />
    <MoreRows total={holder.length} unit="个月"><TableWrap label="重要股东增减持月度汇总">
      <table className="mm-table">
        <thead><tr>{['月份', '增持', '减持', '净额', '记录', '估算', '无价'].map(h => <th key={h} scope="col">{h}</th>)}</tr></thead>
        <tbody>{holder.map(m => <tr key={m.month}><td>{mmd(m.month)}</td><td className="num">{yi(m.increase)}</td><td className="num">{yi(m.decrease)}</td><td className={`num ${tone(m.net)}`}>{signedYi(m.net)}</td><td className="num">{m.records}</td><td className="num">{m.estimated}</td><td className="num">{m.unpriced}</td></tr>)}</tbody>
      </table>
    </TableWrap></MoreRows></div>
    <p className="mm-method">{METHOD.holder}</p>
    </PlainFold>

    <PlainFold id="ths-market-financing" title="公司从股市拿钱" plain={raised === null ? `${mmd(f.month)}的金额暂时算不出来。` : `${mmd(f.month)}，靠上市、增发（再发新股）和可转债一共拿了 ${yi(raised)}元。`}>
    <h3 className="tm-sub">市场融资：IPO / 增发 / 可转债</h3>
    <MoreRows total={financing.length} unit="个月"><TableWrap label="市场融资月度汇总">
      <table className="mm-table">
        <thead><tr>{['月份', 'IPO', '增发', '可转债', '合计'].map(h => <th key={h} scope="col">{h}</th>)}</tr></thead>
        <tbody>{financing.map(m => {
          const parts = [m.ipo, m.seo, m.cb]
          const total = parts.every(v => v === null) ? null : parts.reduce<number>((a, v) => a + (v ?? 0), 0)
          return <tr key={m.month}><td>{mmd(m.month)}</td><td className="num">{yi(m.ipo)}<small>{m.ipoCount} 家</small></td><td className="num">{yi(m.seo)}<small>{m.seoCount} 家</small></td><td className="num">{yi(m.cb)}<small>{m.cbCount} 只</small></td><td className="num">{yi(total)}</td></tr>
        })}</tbody>
      </table>
    </TableWrap></MoreRows>
    <p className="mm-method">{METHOD.financing}</p>
    </PlainFold>

    <PlainFold id="ths-market-funds" half title="新发基金" plain={n.shares === null ? `${mmd(n.month)}的份额还没统计全。` : `${mmd(n.month)}，新成立的基金募了 ${fix(n.shares)} 亿份。`}>
    <h3 className="tm-sub">新发基金规模</h3>
    <div className="tm-duo"><MoodChart label="新成立基金月度募集份额" kind="bar" colorBy="sign" zeroBase points={funds.map(m => ({ date: `${m.month}-01`, value: m.shares }))} format={v => `${v.toFixed(2)} 亿份`} tick={ym} />
    <MoreRows total={funds.length} unit="个月"><TableWrap label="新发基金月度汇总">
      <table className="mm-table">
        <thead><tr>{['月份', '募集份额', '其中偏股', '基金数'].map(h => <th key={h} scope="col">{h}</th>)}</tr></thead>
        <tbody>{funds.map(m => <tr key={m.month}><td>{mmd(m.month)}{m.complete === false ? <small>不完整</small> : null}</td><td className="num">{m.shares === null ? '—' : `${fix(m.shares)} 亿份`}</td><td className="num">{m.equityShares === null ? '—' : `${fix(m.equityShares)} 亿份`}</td><td className="num">{m.funds}</td></tr>)}</tbody>
      </table>
    </TableWrap></MoreRows></div>
    <p className="mm-method">{METHOD.funds}</p>
    </PlainFold>
  </>
}

function RatesCard({ data }: { data: ThsMarketData }): JSX.Element {
  const t = data.rates.treasury, s = data.rates.shibor
  const lt = t.at(-1), ls = s.at(-1)
  const first = t[0]
  const moved = lt?.[1] == null || first?.[1] == null || lt[1] === first[1] ? '' : `，比 ${first[0]} ${lt[1] > first[1] ? '高' : '低'}`
  return <PlainFold id="ths-market-rates" half title="货币与债市风向" plain={lt?.[1] == null ? '借钱的利息这次没拿到。' : `政府借 10 年的钱，年利息 ${fix(lt[1])}%${moved}。`}>
    <p className="mm-method">单位 %，近一年日度。10 年国债 / 2 年国债是政府借 10 年 / 2 年的利息，Shibor 是银行之间短期借钱的利息。</p>
    <dl className="tm-summary">
      <div><dt>10 年国债</dt><dd>{lt ? fix(lt[1], 4) : '—'}</dd><small>{lt?.[0]}</small></div>
      <div><dt>2 年国债</dt><dd>{lt ? fix(lt[2], 4) : '—'}</dd><small>{lt?.[0]}</small></div>
      <div><dt>Shibor 隔夜</dt><dd>{ls ? fix(ls[1], 4) : '—'}</dd><small>{ls?.[0]}</small></div>
      <div><dt>Shibor 1 周</dt><dd>{ls ? fix(ls[2], 4) : '—'}</dd><small>{ls?.[0]}</small></div>
    </dl>
    <div className="tm-duo tm-duo--even"><MoodChart label="10 年期国债收益率" points={t.map(([date, v]) => ({ date, value: v }))} format={v => `${v.toFixed(3)}%`} tick={ym} />
    <MoodChart label="Shibor 隔夜利率" points={s.map(([date, v]) => ({ date, value: v }))} format={v => `${v.toFixed(3)}%`} tick={ym} /></div>
    <p className="mm-method">{METHOD.rates} 宏观 M2、社融与 LPR 见 <Link to="/monitor">宏观温度</Link>。</p>
  </PlainFold>
}

function StyleCard({ data }: { data: ThsMarketData }): JSX.Element {
  const [id, setId] = useState(data.style[0].id)
  const pair = data.style.find(p => p.id === id) ?? data.style[0]
  const head = data.style[0]
  const lead = head.rel20 === null ? '最近谁更强暂时算不出来。' : `近 20 个交易日，${head.rel20 >= 0 ? head.num : head.den} 比 ${head.rel20 >= 0 ? head.den : head.num} 强 ${fix(Math.abs(head.rel20))}%。`
  return <PlainFold id="ths-market-style" title="大小盘与成长价值风格" plain={lead}>
    <p className="mm-method">比值上升 = 分子指数相对更强。</p>
    <TableWrap label="风格相对强弱">
      <table className="mm-table">
        <thead><tr>{['对比', '分子 / 分母', '近 20 日', '近 60 日'].map(h => <th key={h} scope="col">{h}</th>)}</tr></thead>
        <tbody>{data.style.map(p => <tr key={p.id}><th scope="row">{p.label}</th><td>{p.num} / {p.den}</td><td className={`num ${tone(p.rel20)}`}>{signedPct(p.rel20)}</td><td className={`num ${tone(p.rel60)}`}>{signedPct(p.rel60)}</td></tr>)}</tbody>
      </table>
    </TableWrap>
    <Segmented items={data.style.map(p => ({ id: p.id, label: p.label }))} value={pair.id} onChange={setId} label="风格曲线" />
    <MoodChart label={`${pair.num} ÷ ${pair.den} 比值（起点 = 100）`} points={pair.series.map(([date, value]) => ({ date, value }))} format={v => v.toFixed(2)} refs={[{ value: 100, label: '起点' }]} tick={ym} />
    <p className="mm-method">{METHOD.style} 正值（红）表示分子跑赢，负值（绿）表示分母跑赢。</p>
  </PlainFold>
}

/** 关联板块：名称 + 当日涨跌幅 + 主力净流入，逐行列出。 */
function BoardCells({ item, withFlow }: { item: OverseasItem; withFlow?: boolean }): JSX.Element {
  return <ul className="tm-boards">{item.boards.map(b => <li key={b.code}>
    <span>{b.name}</span> <span className={tone(b.pct)}>{signedPct(b.pct)}</span>
    {withFlow ? <small className={tone(b.flow)}>主力 {signedYi(b.flow)}</small> : null}
  </li>)}</ul>
}

/** 同向标记：外盘涨跌与各关联板块当日涨跌符号相同的个数 / 有效观测数。 */
function sameDir(item: OverseasItem): string {
  const obs = item.boards.filter(b => b.pct !== null && b.pct !== 0 && item.pct)
  if (!obs.length) return '—'
  return `${obs.filter(b => Math.sign(b.pct as number) === Math.sign(item.pct as number)).length} / ${obs.length}`
}

function OverseasBody({ o }: { o: Overseas }): JSX.Element {
  const [market, setMarket] = useState<'US' | 'HK'>('US')
  const anomalies = o.items.filter(i => i.anomaly).sort((a, b) => Math.abs(b.z ?? 0) - Math.abs(a.z ?? 0) || Math.abs(b.pct ?? 0) - Math.abs(a.pct ?? 0))
  const list = o.items.filter(i => i.market === market)
  const z = (i: OverseasItem): string => (i.z === null ? '—' : `${fix(Math.abs(i.z), 1)}σ`)
  return <>
    <h3 className="tm-sub">美股隔夜（{o.usSession} 美东收盘）</h3>
    <p className="mm-method">外盘联动数据日 {o.asOf}（可能比本页其余模块新：中证估值晚间才发布时，本节先行更新）。</p>
    <dl className="tm-summary">{o.indices.map(i => <div key={i.symbol}>
      <dt>{i.name}</dt><dd className={tone(i.pct)}>{signedPct(i.pct)}</dd><small>{i.close === null ? '—' : fix(i.close)}</small>
    </div>)}</dl>
    {o.hkNote ? <p className="mm-method">{o.hkNote}；港股列暂为空，晚些的采集会补上。</p> : null}
    {o.boardsNote ? <p className="mm-method">{o.boardsNote}；A 股板块列暂为空。</p> : null}

    <h3 className="tm-sub">外盘异动与 A 股关联板块当日表现</h3>
    <p className="mm-method">
      本期外盘异动 {o.summary.anomalies} 只；关联板块有效观测 {o.summary.obs} 个，其中当日同向 {o.summary.same} 个。
      {o.boardsTime ? ` 板块数据为 ${o.asOf} ${o.boardsTime}（北京）快照。` : ''}
    </p>
    {anomalies.length ? <MoreRows total={anomalies.length} unit="只"><TableWrap label="外盘异动与关联板块">
      <table className="mm-table">
        <thead><tr>{['外盘标的', '日期', '涨跌幅', 'σ 倍数', '关联 A 股板块（当日涨跌 / 主力净流入）', '同向'].map(h => <th key={h} scope="col">{h}</th>)}</tr></thead>
        <tbody>{anomalies.map(i => <tr key={i.symbol}>
          <th scope="row">{i.name}<small>{i.symbol} · {i.market === 'US' ? '美股' : '港股'}</small></th>
          <td>{i.date}</td>
          <td className={`num ${tone(i.pct)}`}>{signedPct(i.pct)}</td>
          <td className="num">{z(i)}</td>
          <td><BoardCells item={i} withFlow /></td>
          <td className="num">{sameDir(i)}</td>
        </tr>)}</tbody>
      </table>
    </TableWrap></MoreRows> : <p className="mm-empty">本期没有达到阈值的外盘异动</p>}

    <h3 className="tm-sub">全部映射</h3>
    <Segmented items={[{ id: 'US', label: '美股' }, { id: 'HK', label: '港股' }]} value={market} onChange={id => setMarket(id as 'US' | 'HK')} label="外盘市场" />
    <MoreRows key={market} total={list.length} unit="只"><TableWrap label="外盘标的与关联 A 股板块">
      <table className="mm-table">
        <thead><tr>{['外盘标的', '涨跌幅', 'σ 倍数', '关联板块（当日涨跌）', '关联理由'].map(h => <th key={h} scope="col">{h}</th>)}</tr></thead>
        <tbody>{list.map(i => <tr key={i.symbol}>
          <th scope="row">{i.name}<small>{i.symbol}{i.anomaly ? ' · 异动' : ''}</small></th>
          <td className={`num ${tone(i.pct)}`}>{signedPct(i.pct)}</td>
          <td className="num">{z(i)}</td>
          <td><BoardCells item={i} /></td>
          <td className="tm-reason">{i.reason}</td>
        </tr>)}</tbody>
      </table>
    </TableWrap></MoreRows>

    {o.history.days ? <>
      <h3 className="tm-sub">累计观测（自 {o.history.since} 起 {o.history.days} 个交易日）</h3>
      {o.history.rows.length ? <MoreRows total={o.history.rows.length} unit="只"><TableWrap label="外盘异动累计同向次数">
        <table className="mm-table">
          <thead><tr>{['外盘标的', '异动天数', '板块观测', '当日同向'].map(h => <th key={h} scope="col">{h}</th>)}</tr></thead>
          <tbody>{o.history.rows.map(r => <tr key={r.symbol}><th scope="row">{r.name}<small>{r.symbol}</small></th><td className="num">{r.events}</td><td className="num">{r.obs}</td><td className="num">{r.same}</td></tr>)}</tbody>
        </table>
      </TableWrap></MoreRows> : <p className="mm-empty">累计期内没有外盘异动记录</p>}
      <p className="mm-method">样本从上线日开始逐日累积，天数很少时只是个例，不构成统计规律。</p>
    </> : null}
    {o.boardIssues.length ? <p className="mm-method">以下板块名称与映射表不符，已不展示：{o.boardIssues.join('；')}。</p> : null}
    <p className="mm-method">{METHOD.overseas(o.thresholds)}</p>
    <p className="mm-method">{METHOD.overseasBoards}</p>
    <p className="mm-method">{METHOD.overseasMap(o.mapReviewed)} 美股、港股、A 股指数热力图见 <Link to="/pulse">股市热力图</Link>。</p>
  </>
}

function OverseasCard({ data }: { data: ThsMarketData }): JSX.Element {
  const o = data.overseas
  const nasdaq = o?.indices.find(i => i.name === '纳斯达克') ?? o?.indices[0]
  const lead = !o ? '这一块这次没拿到数据。' : `${nasdaq ? `昨晚${nasdaq.name} ${signedPct(nasdaq.pct)}，` : ''}${o.summary.anomalies ? `${o.summary.anomalies} 只外盘股票涨跌得比平时大很多` : '没有哪只外盘股票涨跌特别大'}。`
  return <PlainFold id="ths-market-overseas" title="外盘联动" plain={lead}>
    <p className="mm-method">隔夜美股与当日港股的涨跌，对照本站整理的关联 A 股板块当天表现。「异动」指涨跌比它平时大很多。</p>
    {data.overseas ? <OverseasBody o={data.overseas} /> : <EmptyState title="暂无外盘联动数据">{data.overseasError ? `本次未更新：${data.overseasError}` : '本节数据缺失，其余模块不受影响。'}</EmptyState>}
  </PlainFold>
}

export default function ThsMarket(): JSX.Element {
  const [data, setData] = useState<ThsMarketData | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  const retry = () => { setLoading(true); setError(null); setData(null); setAttempt(n => n + 1) }
  useEffect(() => {
    const controller = new AbortController()
    loadDataJson<unknown>('ths-tab-market.json', { signal: controller.signal, fresh: attempt > 0 })
      .then((body: unknown) => {
        if (controller.signal.aborted) return
        const parsed = asThsMarket(body)
        if (!parsed) { setError('数据文件格式不对'); setData(null); return }
        setData(parsed)
        setError(null)
      })
      .catch((e: unknown) => {
        if (controller.signal.aborted) return
        setData(null)
        setError(e instanceof Error ? e.message : '网络错误')
      })
      .finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [attempt])
  return (
    <Page className="mm-page tm-page tp-page">
      <PageTitle>同花顺 · 市场</PageTitle>
      <ThsTabs />
      <p className="mm-disclaimer">{THS_DISCLAIMER}</p>
      {loading ? <p role="status">正在读取市场数据…</p> : error ? (
        <LoadError reason="同花顺市场这份读数现在拿不到。" detail={error} onRetry={retry} />
      ) : !data ? <EmptyState title="暂无市场数据">收盘后完整采集成功再更新；数据文件缺失、不可用或格式异常时不展示。</EmptyState> : <>
        <p className="mm-method">数据日期：{data.asOf}（收盘后）</p>
        <Summary data={data} />
        <ValuationCard data={data} />
        <SupplyCard data={data} />
        <RatesCard data={data} />
        <StyleCard data={data} />
        <OverseasCard data={data} />
        <PlainFold id="ths-market-notes" note title="口径与未纳入项" plain={`有 ${METHOD.skipped.length} 类数据这里没放，原因写在里面。`}>
          <p className="mm-method">采集时间：{new Date(data.generatedAt).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false })}（北京）。所有分区与强弱均为历史统计描述，不构成投资建议。</p>
          <ul className="tm-list">{METHOD.skipped.map(s => <li key={s}>{s}</li>)}</ul>
          <p className="mm-method">站内相关：<Link to="/market-mood">开盘啦 · 市场情绪</Link>（北向、融资余额） · <Link to="/invest/national-team">国家队持仓</Link> · <Link to="/pulse">股市热力图</Link> · <Link to="/monitor">宏观温度</Link>。</p>
          <p className="mm-method">公开来源：{data.sources.map((s, i) => <React.Fragment key={s.url}>{i ? '、' : ''}<a href={s.url} target="_blank" rel="noreferrer">{s.label}</a></React.Fragment>)}。</p>
        </PlainFold>
      </>}
    </Page>
  )
}

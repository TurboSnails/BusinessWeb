import InvestmentOutline from '../components/InvestmentOutline'
import React, { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import PlainCard from '../components/PlainCard'
import PlainFold from '../components/PlainFold'
import { LoadError, Page, PageDataFreshness, TableWrap, type DatasetFreshnessItem } from '../components/ui'
import { datasetErrorText, isAbortError, loadDataset } from '../utils/dataJson'
import CompareTable from '../features/tech-etf-compare/CompareTable'
import GrowthPanel from '../features/tech-etf-compare/GrowthPanel'
import HoldingsSection from '../features/tech-etf-compare/HoldingsSection'
import {
  GROUP_LABEL, RISK_LIMIT, aumText, parseTechEtfData, pct, pp, signOf, summarize, type FundRow, type TechEtfData,
} from '../features/tech-etf-compare/data'
import { crisisPlain, glancePlain, holdingsPlain, notesPlain, plainRows, plainTitle, semisExample, sincePlain } from '../features/tech-etf-compare/plain'
import '../features/us-data-center/us-data-center.css'
import '../features/tech-etf-compare/tech-etf-compare.css'

type Load = { state: 'loading' } | { state: 'error'; message: string } | { state: 'ok'; data: TechEtfData; freshness: DatasetFreshnessItem['freshness'] }

const names = (rows: FundRow[], w: '5y' | '10y'): string => rows.map(f => `${f.symbol}（${pp(f.windows[w]!.excess)}）`).join('、')

function concentrationText(data: TechEtfData): string {
  const parts = ['XLK', 'VGT', 'SMH'].flatMap(sym => {
    const h = data.holdings[sym]
    const o = data.overlapQqq[sym]
    return h ? [`${sym} 前十大占 ${pct(h.top10, 0)}${o !== null && o !== undefined ? `、和 QQQ 重合 ${pct(o, 0)}` : ''}`] : []
  })
  return parts.length ? `${parts.join('；')}。` : ''
}

/** XLK 在各起点的胜负：几个起点跑赢；从哪个起点往后每个都领先 1 个百分点以上 */
function startVerdict(data: TechEtfData, fund: FundRow): string {
  const xs = data.startDates.map((d, i) => ({ d, x: fund.sinceStart[i] })).filter(r => r.x)
  const wins = xs.filter(r => r.x!.excess > 0).length
  let k = xs.length
  while (k > 0 && xs[k - 1]!.x!.excess > 0.01) k--
  const tail = k < xs.length ? `领先超过 1 个百分点的，是从「${xs[k]!.d.label}」及以后起算。` : '没有哪段起点能稳定领先 1 个百分点以上。'
  return `表里 ${xs.length} 个起点中 ${fund.symbol} 跑赢 ${wins} 个；${tail}`
}

function Glance({ data }: { data: TechEtfData }): JSX.Element {
  const s = summarize(data)
  const xlk = s.sinceQqq.find(x => x.fund.symbol === 'XLK')
  const xlkRow = data.funds.find(f => f.symbol === 'XLK')
  const i2009 = data.startDates.findIndex(d => d.date === '2009-03-09')
  const xlk2009 = xlkRow && i2009 >= 0 ? xlkRow.sinceStart[i2009] : null
  const q = s.bench
  return <>
    <ul className="tec-glance__list">
      <li>
        <strong>近 5 年跑赢 QQQ 的：{s.beat5.length} / {s.beat5.length + s.lag5.length} 只。</strong>
        {s.beat5.length > 0 && <> {names(s.beat5.slice(0, 6), '5y')}{s.beat5.length > 6 && ' 等'}（括号里是每年多赚的百分点）。</>}
        QQQ 同期年化 {pct(q.windows['5y']?.ann)}。
      </li>
      <li>
        <strong>近 10 年跑赢的：{s.beat10.length} / {s.beat10.length + s.lag10.length} 只。</strong>
        {s.beat10.length > 0 && <> {names(s.beat10.slice(0, 6), '10y')}{s.beat10.length > 6 && ' 等'}。</>}
        QQQ 同期年化 {pct(q.windows['10y']?.ann)}。
      </li>
      {xlk && <li>
        <strong>但起点很关键：</strong>从 1999 年 3 月 QQQ 上市拿到今天，XLK 年化 {pct(xlk.stat.ann)}、QQQ {pct(xlk.stat.benchAnn)}，XLK 每年{xlk.stat.excess >= 0 ? '多' : '少'} {(Math.abs(xlk.stat.excess) * 100).toFixed(1)} 个百分点；
        {xlk2009 && <>从 2009 年 3 月金融危机底部算起是 {pp(xlk2009.excess)}；</>}
        近 5 年 {pp(xlkRow?.windows['5y']?.excess)}、近 10 年 {pp(xlkRow?.windows['10y']?.excess)}。{xlkRow && startVerdict(data, xlkRow)}见「起点不同，结论不同」。
      </li>}
      <li>
        <strong>代价是回撤：</strong>{s.within25.length === 0 ? `表里 ${data.funds.length} 只基金的历史最大回撤全都超过 25%；` : `表里只有 ${s.within25.map(f => f.symbol).join('、')} 的历史最大回撤没超过 25%；`}
        QQQ 自己从 {q.drawdown?.peak?.slice(0, 4)} 年高点跌掉过 {pct(Math.abs(q.drawdown?.dd ?? 0), 0)}（{q.drawdown?.trough?.slice(0, 4)} 年见底），
        {s.worstDD && s.worstDD.symbol !== q.symbol && <>最深的 {s.worstDD.symbol} 跌掉过 {pct(Math.abs(s.worstDD.drawdown?.dd ?? 0), 0)}；</>}
        2022 年这一轮 QQQ 跌了 {pct(Math.abs(q.crises.y2022?.maxDD ?? 0), 0)}。以 25% 为回撤上限的话，这些基金都只适合当组合里的一部分，而不是全部仓位。
      </li>
      <li>
        <strong>跑赢主要靠集中：</strong>过去几年科技板块 ETF 的超额，大多来自英伟达、苹果、微软、博通等少数几只超大市值股和半导体；
        {concentrationText(data)}集中带来超额，也带来更深的回撤和更大的换风格风险。
      </li>
    </ul>
    <p className="tec-disclaimer">以上是历史数据的整理，不预测未来，也不是买卖建议。</p>
  </>
}

function SinceStartTable({ data }: { data: TechEtfData }): JSX.Element {
  const funds = data.funds.filter(f => f.symbol !== data.benchmark && f.symbol !== 'QQQM')
  const bench = data.funds.find(f => f.symbol === data.benchmark)!
  return <TableWrap label="不同起点持有到今天：年化超额" stickyFirst className="tec-since-wrap">
    <table className="ui-table tec-since">
      <caption className="visually-hidden">从不同起点持有到 {data.asOf}，各基金年化收益减 QQQ 年化收益（百分点）</caption>
      <thead><tr>
        <th scope="col">从这天起持有</th>
        <th scope="col" className="is-num">QQQ 年化</th>
        {funds.map(f => <th key={f.symbol} scope="col" className="is-num">{f.symbol}</th>)}
      </tr></thead>
      <tbody>{data.startDates.map((d, i) => <tr key={d.date}>
        <th scope="row">{d.label}</th>
        <td className="is-num">{pct(bench.sinceStart[i]?.ann ?? funds.map(f => f.sinceStart[i]?.benchAnn).find(v => v !== undefined) ?? null)}</td>
        {funds.map(f => {
          const x = f.sinceStart[i]
          return <td key={f.symbol} className="is-num" data-change={signOf(x?.excess)}>{x ? pp(x.excess) : <span className="tec-na">未成立</span>}</td>
        })}
      </tr>)}</tbody>
    </table>
  </TableWrap>
}

function CrisisTable({ data }: { data: TechEtfData }): JSX.Element {
  return <TableWrap label="历次大跌的最大回撤" stickyFirst className="tec-crisis-wrap">
    <table className="ui-table tec-crisis">
      <caption className="visually-hidden">历次大跌期间各基金逐日收盘的最大回撤</caption>
      <thead><tr>
        <th scope="col">基金</th>
        {data.crises.map(c => <th key={c.id} scope="col" className="is-num">{c.label}</th>)}
        <th scope="col" className="is-num">有数据以来最深</th>
        <th scope="col" className="is-num">回到前高</th>
      </tr></thead>
      <tbody>{data.funds.map(f => <tr key={f.symbol} className={f.symbol === data.benchmark ? 'tec-row-bench' : undefined}>
        <th scope="row">{f.symbol}</th>
        {data.crises.map(c => {
          const x = f.crises[c.id]
          return <td key={c.id} className="is-num" data-risk={x && x.maxDD <= RISK_LIMIT ? 'over' : undefined} title={x ? `${x.peak} → ${x.trough}${x.partial ? '（基金在这轮下跌中途才成立，只算了后半段）' : ''}` : undefined}>
            {x ? <>{pct(x.maxDD, 0)}{x.partial && <sup>*</sup>}</> : <span className="tec-na">未成立</span>}
          </td>
        })}
        <td className="is-num" data-risk={f.drawdown && f.drawdown.dd <= RISK_LIMIT ? 'over' : undefined}>{f.drawdown ? <>{pct(f.drawdown.dd, 0)}<small>{f.drawdown.peak?.slice(0, 7)} → {f.drawdown.trough?.slice(0, 7)}</small></> : '—'}</td>
        <td className="is-num">{f.drawdown ? (f.drawdown.recovered ? <>{f.drawdown.recovered.slice(0, 7)}<small>水下 {(f.drawdown.underwaterDays / 365.25).toFixed(1)} 年</small></> : '尚未回到') : '—'}</td>
      </tr>)}</tbody>
    </table>
  </TableWrap>
}

function FundNotes({ data }: { data: TechEtfData }): JSX.Element {
  return <dl className="tec-notes">
    {data.funds.map(f => <div key={f.symbol}>
      <dt><strong>{f.symbol}</strong> {f.meta.name}<small>{GROUP_LABEL[f.meta.group]} · {f.meta.issuer} · 费率 {pct(f.meta.expenseRatio, 2)} · 规模 {aumText(f.meta.aum)} 美元 · 成立 {f.meta.inception ?? '—'}</small></dt>
      <dd>跟踪：{f.meta.index}。{f.meta.note}{f.meta.validFrom && `本页价格从 ${f.meta.validFrom} 起算。`}</dd>
    </div>)}
  </dl>
}

export default function TechEtfCompare(): JSX.Element {
  const [load, setLoad] = useState<Load>({ state: 'loading' })
  const [retry, setRetry] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    setLoad({ state: 'loading' })
    loadDataset('tech-etf-compare.json', { safeParse: (v: unknown) => { try { return { success: true as const, data: parseTechEtfData(v) } } catch (e) { return { success: false as const, error: { issues: [{ path: [], message: e instanceof Error ? e.message : String(e) }] } } } } }, { signal: controller.signal })
      .then(res => setLoad({ state: 'ok', data: res.data, freshness: res.freshness }))
      .catch((error: unknown) => { if (!isAbortError(error)) setLoad({ state: 'error', message: datasetErrorText(error) }) })
    return () => controller.abort()
  }, [retry])

  return <Page className="tec-page" title="美股科技 ETF 对比">
    <header className="tec-hero">
      <p className="tec-eyebrow">ETF 选品 · 美股科技与成长</p>
      <h2 className="tec-hero__title">科技 ETF 能长期跑赢 QQQ 吗？</h2>
      <p>QQQ 一次买一百家在纳斯达克上市的大公司。这里把 XLK 等同类基金放在一起，看谁比它赚得多、谁跌得更狠。每个美股交易日收盘后更新，收益算进了分红。</p>
    </header>
    {load.state === 'loading' && <p className="tec-empty" aria-live="polite">正在读取数据…</p>}
    {load.state === 'error' && <LoadError reason={load.message} onRetry={() => setRetry(n => n + 1)} />}
    {load.state === 'ok' && <>
      <PlainCard testId="tec-plain" title={plainTitle(load.data)}
        action={<>不用挑。不会选就先<Link to="/invest/etf">买整个大盘</Link>；想多放点科技，QQQ 一只就够，别把钱全放进来。</>}
        rows={plainRows(load.data)}
        note="过去赚得多，以后不一定还多。这不是买卖建议。" />
      <PageDataFreshness datasets={[{ label: '价格截至', freshness: load.freshness }]}
        note={load.data.priceFailures.length ? `本次未取到：${load.data.priceFailures.join('；')}（沿用上次）` : undefined} />
      <InvestmentOutline label="科技基金比较目录" items={[
        { id: 'tec-glance', label: '讲细一点' },
        { id: 'tec-hold', label: '装了什么' },
        { id: 'tec-table', label: '收益对比' },
        { id: 'tec-chart', label: '走势' },
        { id: 'tec-crisis', label: '大跌时' },
        { id: 'tec-since', label: '哪天买的' },
        { id: 'tec-howto', label: '怎么选' },
        { id: 'tec-notes', label: '基金资料' },
      ]} />
      <PlainFold id="tec-glance" title="讲细一点" plain={glancePlain(load.data)}><Glance data={load.data} /></PlainFold>

      <PlainFold id="tec-hold" title="每只基金装了什么" plain={holdingsPlain(load.data)}>
        <HoldingsSection data={load.data} />
      </PlainFold>

      <PlainFold id="tec-table" title="收益对比表" plain="每只基金一行，点表头可以排序。">
        <p className="tec-lead">点表头排序。年化收益按市价、分红再投资，截至 {load.data.asOf}；「—」表示成立不满这个期限。</p>
        <CompareTable data={load.data} />
      </PlainFold>

      <PlainFold id="tec-chart" title="走势与回撤" plain="同一天各放一万美元，看各自变成多少、中间跌过多少。">
        <p className="tec-lead">选几只基金，看同一天投进 $10,000 后各自变成多少，以及一路上最多跌了多少。悬停或点按图表看当周读数。</p>
        <GrowthPanel data={load.data} />
      </PlainFold>

      <PlainFold id="tec-crisis" title="历次大跌跌了多少" plain={crisisPlain(load.data)}>
        <p className="tec-lead">逐日收盘计算的最大回撤，红色 = 超过 25%。<sup>*</sup> 表示基金在这轮下跌中途才成立，只算了它经历的那一段。</p>
        <CrisisTable data={load.data} />
      </PlainFold>

      <PlainFold id="tec-since" title="起点不同，结论不同" plain={sincePlain(load.data)}>
        <p className="tec-lead">从表里这些日子买入、一直拿到 {load.data.asOf}，每年比 QQQ 多（+）或少（−）几个百分点。从泡沫顶部买和从底部买，得出的「谁更好」可能相反。</p>
        <SinceStartTable data={load.data} />
      </PlainFold>

      <PlainFold id="tec-howto" title="怎么选" plain="先想好跌一半能不能忍，再看赚多少。" className="tec-howto">
        <ol>
          <li><strong>先想能不能忍得住跌。</strong>{summarize(load.data).within25.length === 0 ? '表里每只基金都跌掉过四分之一以上。' : `表里只有 ${summarize(load.data).within25.map(f => f.symbol).join('、')} 没跌掉过四分之一。`}少放一点钱，亏的也少一点。</li>
          <li><strong>看看是不是买重了。</strong>名字不同的基金，装的可能是同几家公司。已经有 QQQ，再买 XLK，等于又买一遍苹果、英伟达和微软。</li>
          <li><strong>看它是不是一直赢。</strong>只有最近几年赢的，多半是碰上了某几只股票大涨，换个日子买就不一定了。</li>
          <li><strong>同样的东西，挑收费低的。</strong>两只基金买的公司一样时，才值得比收费。</li>
          <li><strong>别只看谁过去涨得多。</strong>{semisExample(load.data)}先定好最多放多少钱，再决定买哪只。</li>
        </ol>
        <p className="tec-disclaimer">本页只整理公开数据，不推荐买入或卖出任何一只基金。</p>
      </PlainFold>

      <PlainFold id="tec-notes" title="每只基金是什么" plain={notesPlain(load.data)}>
        <FundNotes data={load.data} />
      </PlainFold>

      <details className="tec-method">
        <summary>口径与数据来源</summary>
        <ul>
          <li>价格：Yahoo Finance 日线复权收盘价（含拆股与分红再投资），这是市价口径；基金公司官网通常同时公布净值（NAV）口径，两者每年差几个基点。</li>
          <li>区间起点取「起点日当天或之前最后一个收盘」；超过 1 年的区间年化，不足 1 年的只给累计。超额 = 同一区间基金年化 − QQQ 年化。</li>
          <li>最大回撤按逐日收盘；走势图里的回撤按周收盘，会稍浅。波动 = 日收益标准差 × √252。夏普的无风险利率用{load.data.rfSource ?? '（本次未取到，夏普暂缺）'}。</li>
          <li>滚动胜率：按月末滚动，每个 N 年窗口里基金年化高于 QQQ 记一次跑赢。</li>
          <li>持仓：各基金公司官网的持仓文件（来源链接见每只基金的持仓展开处），重合度 = 共同持股权重取小值求和；境外上市股票（如台积电本地股）与美国存托凭证代码不同时算作不同股票。</li>
          <li>费率、规模：Yahoo Finance 报价里的基金净费率与净资产；成立日：Yahoo 基金资料。</li>
        </ul>
      </details>
    </>}
  </Page>
}

import { hold } from '../utils/hold'
import { Details } from '../components/ui/Details'
import React, { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import PlainCard from '../components/PlainCard'
import PlainFold, { openFold } from '../components/PlainFold'
import { Callout, Card, Page, PageDataFreshness, Segmented, TableWrap } from '../components/ui'
import { PageTitle } from '../components/ui/PageTabs'
import {
  asEtfTiming, CRITERIA, isRecent, staleDays, verdictSummary,
  type EtfTiming, type ShadowItem, type ShadowLatest, type Research, type ResearchRow, type StrategyKey, type Verdict, type WindowStat,
} from '../features/etf-timing/model'
import { LONG_DOC, OOS_ASOF, OOS_DOC, OOS_ROWS, OOS_SPLITS, OOS_VERDICTS, SCRIPTS } from '../features/etf-timing/oos'
import { monthDay } from '../utils/monthDay'
import { glueNumbers } from '../utils/plainWrap'
import { loadDataJson } from '../utils/dataJson'
import '../styles/etf-timing.css'
import { PlanChartLoader } from '../features/etf-signal-plans/PlanChartLoader'
import { PairBars, StatusGrid, priceChartPath } from '../features/etf-timing/charts'
import { Y1ParallelSection } from '../features/etf-timing/Y1ParallelSection'
type Load = { state: 'loading' } | { state: 'error'; message: string } | { state: 'ok'; data: EtfTiming }

function useEtfTiming(): Load {
  const [load, setLoad] = useState<Load>({ state: 'loading' })
  useEffect(() => {
    const controller = new AbortController()
    loadDataJson<unknown>('etf-timing.json', { signal: controller.signal })
      .then(body => {
        const data = asEtfTiming(body)
        setLoad(data ? { state: 'ok', data } : { state: 'error', message: '数据文件格式不对' })
      })
      .catch((e: unknown) => { if (!controller.signal.aborted) setLoad({ state: 'error', message: e instanceof Error ? e.message : '网络错误' }) })
    return () => controller.abort()
  }, [])
  return load
}

// 数字格式：带单位、真正的负号
const num = (x: number | null | undefined, digits = 1): string => (x == null || !Number.isFinite(x) ? '—' : x.toFixed(digits).replace('-', '−'))
const pct = (x: number | null | undefined): string => (x == null || !Number.isFinite(x) ? '—' : `${num(x)}%`)
const delta = (x: number): string => `${x > 0 ? '+' : ''}${num(x)}`
const IDX_NAME: Record<string, string> = { H00300: '沪深300', H00905: '中证500', H00852: '中证1000', H00016: '上证50', H00922: '中证红利' }
const idxName = (r: ResearchRow): string => IDX_NAME[r.code] ?? r.name.replace(/全收益$|收益$/, '')
const md = (d: string): string => `${Number(d.slice(5, 7))}月${Number(d.slice(8, 10))}日`

/* ---------- 当前结论 ---------- */
const recentCount = (latest: ShadowLatest): number => latest.items.filter(i => isRecent(i.hs.lastSignal, latest.asOf)).length

function Summary({ latest }: { latest: ShadowLatest }): JSX.Element {
  const bull = latest.timing.hs300Bull
  const state = bull === null ? '还不知道规则能否新增买入' : bull ? '规则允许新增买入' : '规则暂不新增买入'
  const { n, hsHolding, missing } = latest.summary
  const coverage = missing ? `另有 ${missing} 只缺数据。` : '数据已齐。'
  return (
    <section className="et-summary" aria-label="模拟买卖记录">
      <PlainCard title="这页记录规则怎样模拟买卖。" tone={bull === false ? 'bad' : bull ? 'good' : 'missing'}
        action={glueNumbers(`你不用操作。${monthDay(latest.asOf)}收盘后，${state}。`)}
        rows={[
          { id: 'count', label: '名单', word: `共 ${n + missing} 只，已查到 ${n} 只。模拟持有 ${hsHolding} 只，未持有 ${n - hsHolding} 只。${coverage}`, tone: 'mid' },
          { id: 'recent', label: '近 7 天有变化', word: `${recentCount(latest)} 只`, tone: 'mid' },
          { id: 'proof', label: '这条规则灵不灵', word: '还没验证完', tone: 'mid' },
        ]} />
    </section>
  )
}

/* ---------- 当前名单（分组） ---------- */
function signalText(i: ShadowItem): string {
  const s = i.hs.lastSignal
  if (i.hs.pending) return `下一交易日${i.hs.pending === 'buy' ? '进场' : '离场'}`
  if (!s) return i.hs.holding ? '持有中' : '空仓'
  return `${md(s.date)}${s.side === 'buy' ? '进场' : '离场'}`
}

function EtfList({ items, asOf }: { items: ShadowItem[]; asOf: string }): JSX.Element {
  return (
    <ul className="et-list">
      {items.map(i => {
        const recent = isRecent(i.hs.lastSignal, asOf)
        return (
          <li key={i.code} className="et-list__item">
            <div className="et-list__name"><Link to={priceChartPath(i)} title="看价格与买卖信号图">{i.name}</Link><code>{i.code}</code></div>
            <div className="et-list__state">
              <span className={`et-chip ${i.hs.holding ? 'is-hold' : 'is-flat'}`}>{i.hs.holding ? '持有' : '空仓'}</span>
              <span className={recent ? 'et-list__sig is-recent' : 'et-list__sig'}>{signalText(i)}</span>
            </div>
            <div className="et-list__cmp">对照（创业板比值）：{i.cyb.holding ? '持有' : '空仓'}</div>
          </li>
        )
      })}
    </ul>
  )
}

/** 选一只 ETF 在页内看价格—信号图；选中后才拉行情。 */
function InlinePriceChart({ items }: { items: ShadowItem[] }): JSX.Element {
  const [code, setCode] = useState('')
  const picked = items.find(i => i.code === code)
  const sorted = useMemo(() => [...items].sort((a, b) => a.code.localeCompare(b.code)), [items])
  return (
    <div className="et-group" role="region" aria-label="单只价格图">
      <h3>单只价格图</h3>
      <label className="et-pick">
        <span>选一只 ETF</span>
        <select value={code} onChange={e => setCode(e.target.value)}>
          <option value="">请选择…</option>
          {sorted.map(i => <option key={i.code} value={i.code}>{i.name}（{i.code}）</option>)}
        </select>
      </label>
      {picked ? <PlanChartLoader key={picked.code} code={picked.code} name={picked.name} /> : <p className="et-lead">选中后现场拉取腾讯日线，画出价格、规则持仓段和买卖点。</p>}
    </div>
  )
}

/** 数据旧了或缺了一部分：放在结论下面直接看得到 */
function ShadowWarnings({ latest, now }: { latest: ShadowLatest; now: Date }): JSX.Element {
  const stale = staleDays(latest.asOf, now)
  return (
    <>
      {stale > 9 && <Callout tone="warn" title={`影子记录已 ${stale} 天未更新`}>最近一次是 {latest.asOf}；每个交易日收盘后自动运行，可能被行情站限流，下次运行会补上。</Callout>}
      {!latest.complete && <Callout tone="warn" title="这次记录不完整">缺 {latest.summary.missing} 只（行情站限流），不计入事后评估；当天补跑成功会覆盖。</Callout>}
    </>
  )
}

function ShadowSection({ latest }: { latest: ShadowLatest }): JSX.Element {
  const byCode = (a: ShadowItem, b: ShadowItem): number => a.code.localeCompare(b.code)
  const recent = latest.items.filter(i => isRecent(i.hs.lastSignal, latest.asOf)).sort(byCode)
  const recentSet = new Set(recent.map(i => i.code))
  const holding = latest.items.filter(i => i.hs.holding && !recentSet.has(i.code)).sort(byCode)
  const flat = latest.items.filter(i => !i.hs.holding && !recentSet.has(i.code)).sort(byCode)
  const { n, hsHolding } = latest.summary
  return (
    <PlainFold id="et-shadow" title="当前名单" plain={glueNumbers(`已查到 ${n} 只。模拟持有 ${hsHolding} 只，未持有 ${n - hsHolding} 只。近 7 天有 ${recent.length} 只变了。`)}>
    <div className="et-stack">
      <p className="et-lead">冻结名单 {latest.summary.n + latest.summary.missing} 只场内基金（以 ETF 为主，名单版本 {latest.universeVersion ?? '—'}，不按表现增删），每个交易日收盘后记录一次。</p>
      <StatusGrid items={latest.items} asOf={latest.asOf} isRecent={isRecent} />
      <InlinePriceChart items={latest.items} />
      <div className="et-group" role="region" aria-label="近 7 天新信号">
        <h3>近 7 天新信号 <span className="et-count">{recent.length}</span></h3>
        {recent.length ? <EtfList items={recent} asOf={latest.asOf} /> : <p className="et-lead">近 7 天没有新的进场或离场。</p>}
      </div>
      {/* 上面的方块已经列出全部名字，长名单点开再看 */}
      <Details foldId="holding" className="et-group et-group--fold" role="region" aria-label="规则持有中">
        <summary className="summary-plain"><h3>规则持有中（较早进场） <span className="et-count">{holding.length}</span></h3><span className="et-fold-hint">展开</span></summary>
        {holding.length ? <EtfList items={holding} asOf={latest.asOf} /> : <p className="et-lead">没有。</p>}
      </Details>
      <Details foldId="flat" className="et-group et-group--fold">
        <summary className="summary-plain"><h3>空仓（近 7 天无信号） <span className="et-count">{flat.length}</span></h3><span className="et-fold-hint">展开</span></summary>
        <EtfList items={flat} asOf={latest.asOf} />
      </Details>
    </div>
    </PlainFold>
  )
}

/* ---------- 长历史检验 ---------- */
const OTHERS: Array<[StrategyKey, string]> = [['cyb', '创业板比值择时'], ['macd', 'MACD'], ['ma20', '20 日线']]

function PairCell({ a, b, kind }: { a: number | null | undefined; b: number | null | undefined; kind: 'ret' | 'dd' }): JSX.Element {
  if (a == null || b == null || !Number.isFinite(a) || !Number.isFinite(b)) return <td>—</td>
  const d = b - a
  const good = d >= 0 // 收益更高或回撤更浅（回撤为负数，差值为正 = 更浅）
  return (
    <td className="et-pair">
      <span className="et-pair__from">{pct(a)}</span>
      <span className="et-pair__arrow" aria-hidden="true">→</span>
      <span className="et-pair__to">{pct(b)}</span>
      <span className={`et-delta ${good ? 'is-good' : 'is-bad'}`}>{kind === 'dd' ? (d >= 0 ? `浅 ${num(d)}` : `深 ${num(-d)}`) : delta(d)}</span>
    </td>
  )
}

function VerdictBadge({ v }: { v?: Verdict }): JSX.Element {
  if (!v) return <span>—</span>
  if (v.ddPass && v.annualPass) return <span className="et-verdict-badge is-pass">通过</span>
  return <span className="et-verdict-badge is-fail">{!v.ddPass && !v.annualPass ? '两项未过' : v.ddPass ? '年化未过' : '回撤未过'}</span>
}

function ResearchRows({ rows, win, crash, verdicts, showOthers }: { rows: ResearchRow[]; win: string; crash: boolean; verdicts: Map<string, Verdict>; showOthers: boolean }): JSX.Element {
  const ret = (s: WindowStat): number | null | undefined => (crash ? s?.total : s?.annual)
  return (
    <>
      {rows.map(row => {
        const w = row.windows[win]
        return (
          <tr key={row.code}>
            <th scope="row"><span className="et-idx">{idxName(row)}</span></th>
            <PairCell a={ret(w?.hold ?? null)} b={ret(w?.hs ?? null)} kind="ret" />
            <PairCell a={w?.hold?.dd} b={w?.hs?.dd} kind="dd" />
            {showOthers && OTHERS.map(([k]) => <td key={k} className="et-other">{pct(ret(w?.[k] ?? null))}<small>回撤 {pct(w?.[k]?.dd)}</small></td>)}
            <td><VerdictBadge v={verdicts.get(row.code)} /></td>
          </tr>
        )
      })}
    </>
  )
}

function ResearchSection({ r }: { r: Research }): JSX.Element {
  const labels = r.windows.map(w => w[0])
  const [win, setWin] = useState(labels[0] ?? '')
  const [showOthers, setShowOthers] = useState(false)
  const v = verdictSummary(r.verdict)
  const crash = win.includes('～')
  const verdicts = useMemo(() => new Map(r.verdict.map(x => [x.code, x])), [r.verdict])
  const pass = r.results.filter(x => { const vd = verdicts.get(x.code); return vd?.ddPass && vd.annualPass })
  const fail = r.results.filter(x => !pass.includes(x))
  const cols = 4 + (showOthers ? OTHERS.length : 0)
  return (
    <PlainFold id="et-long" title="长历史检验：2011 年起，15 个指数" plain={`只算部分通过：大跌时少亏和长期不吃亏，两项都做到的只有 ${v.both} / ${v.total} 个指数。`}>
    <div className="et-stack">
      <div className="et-verdict-box">
        <p className="et-verdict-box__head">部分通过：两项都过 {v.both} / {v.total}</p>
        <div className="et-verdict-box__bars">
          <div><span>大跌里控回撤</span><strong>{v.dd} / {v.total}</strong></div>
          <div><span>长期年化不吃亏</span><strong>{v.annual} / {v.total}</strong></div>
        </div>
        <p>控回撤稳定，规则没见过的 2011—2018 年同样成立。代价集中在沪深300、上证50、红利、医药、金融地产、通信这类大盘/防御品种，每年少赚 1.5～5 个百分点；中证500/1000、材料、工业、信息等中小盘与周期成长类，收益和回撤都占优。</p>
        <Details foldId="criteria"><summary className="summary-plain">事先写定的标准</summary><p>{CRITERIA}</p></Details>
      </div>
      <div className="et-toolbar">
        <div className="et-seg-scroll"><Segmented<string> label="区间" value={win} onChange={setWin} items={labels.map(l => ({ id: l, label: l.replace(/ \d{4}-\d{2}-\d{2}～\d{4}-\d{2}-\d{2}/, '') }))} /></div>
        <label className="et-toggle"><input type="checkbox" checked={showOthers} onChange={e => setShowOthers(e.target.checked)} /> 显示对照策略</label>
      </div>
      <div className="et-charts">
        <PairBars title={crash ? '区间收益' : '年化收益'} hint="择时的条比一直持有长，说明收益更高" pairs={[...pass, ...fail].map(r => ({ label: idxName(r), hold: crash ? r.windows[win]?.hold?.total : r.windows[win]?.hold?.annual, timing: crash ? r.windows[win]?.hs?.total : r.windows[win]?.hs?.annual }))} />
        <PairBars title="最大回撤" hint="条越短回撤越浅，择时的条比一直持有短才算控住了回撤" pairs={[...pass, ...fail].map(r => ({ label: idxName(r), hold: r.windows[win]?.hold?.dd, timing: r.windows[win]?.hs?.dd }))} />
      </div>
      <TableWrap label="长历史检验结果" stickyFirst>
        <table className="ui-table et-rtable">
          <caption className="visually-hidden">{win}：一直持有与择时的对比</caption>
          <thead>
            <tr>
              <th scope="col">指数</th>
              <th scope="col">{crash ? '区间收益' : '年化收益'}<small>一直持有 → 择时</small></th>
              <th scope="col">最大回撤<small>一直持有 → 择时</small></th>
              {showOthers && OTHERS.map(([k, l]) => <th key={k} scope="col">{l}<small>{crash ? '区间收益' : '年化'}</small></th>)}
              <th scope="col">验收</th>
            </tr>
          </thead>
          <tbody>
            <tr className="et-rgroup"><th colSpan={cols} scope="colgroup">两项都通过 · {pass.length}</th></tr>
            <ResearchRows rows={pass} win={win} crash={crash} verdicts={verdicts} showOthers={showOthers} />
            <tr className="et-rgroup is-fail"><th colSpan={cols} scope="colgroup">未通过 · {fail.length}</th></tr>
            <ResearchRows rows={fail} win={win} crash={crash} verdicts={verdicts} showOthers={showOthers} />
          </tbody>
        </table>
      </TableWrap>
      <p className="et-lead">中证全收益指数（含分红），信号次日收盘成交，单边成本 0.1%；生成于 {r.generatedAt.slice(0, 10)}。「验收」按全期判定，与所选区间无关。{r.errors.length > 0 && ` 本次未取到：${r.errors.join('、')}。`} <a href={LONG_DOC} target="_blank" rel="noreferrer">完整报告</a></p>
    </div>
    </PlainFold>
  )
}

/* ---------- 样本外结论 ---------- */
function OosSection(): JSX.Element {
  return (
    <PlainFold id="et-oos" title="另一个开源项目三套 ETF 规则的样本外检验" plain="换一段新行情再试：两套挑名单的办法不采用，这一条还在观察。">
    <div className="et-stack">
      <p className="et-lead">复现后只用切分点之前的数据挑选、冻结名单，看切分点之后的表现（{OOS_ASOF}，76 只 ETF 等权平均；超额 = 策略年化 − 一直持有年化，单位：百分点）。</p>
      <div className="et-verdicts">
        {OOS_VERDICTS.map(x => <Card key={x.title} title={x.title} className={`et-verdict et-verdict--${x.tone}`}><p>{x.text}</p></Card>)}
      </div>
      <Details foldId="splits" className="et-group et-group--fold">
        <summary className="summary-plain"><h3>三个切分点的数字</h3><span className="et-fold-hint">展开</span></summary>
        <TableWrap label="样本外检验结果" stickyFirst>
          <table className="ui-table et-rtable">
            <thead><tr><th scope="col">项目</th>{OOS_SPLITS.map(s => <th key={s} scope="col">{s}</th>)}</tr></thead>
            <tbody>{OOS_ROWS.map(r => <tr key={r.label}><th scope="row">{r.label}</th>{r.values.map((v, i) => <td key={i}>{v}</td>)}</tr>)}</tbody>
          </table>
        </TableWrap>
      </Details>
      <p className="et-lead">局限：34 只用新浪日线（拆分已复权、分红未复权）；样本外仅 2～4 年且 ETF 间高度相关。<a href={OOS_DOC} target="_blank" rel="noreferrer">完整报告与方法</a></p>
    </div>
    </PlainFold>
  )
}

const bullWord = (bull: boolean | null): string => (bull === null ? '数据缺失' : bull ? '偏进攻' : '偏防守')

export default function EtfTimingLab({ now }: { now?: Date } = {}): JSX.Element {
  const load = useEtfTiming()
  const clock = useMemo(() => now ?? new Date(), [now])
  const data = load.state === 'ok' ? load.data : null
  return (
    <Page className="etf-timing-page">
      <PageTitle>择时实验（还在观察）</PageTitle>
      {load.state === 'loading' && <p role="status" className="et-lead hold-height" style={hold(317, 207)}>正在加载实验数据…</p>}
      {load.state === 'error' && <Callout tone="danger" title="实验数据暂时无法加载">{load.message}。请稍后刷新；数据在每个交易日收盘后自动生成。</Callout>}
      {data?.latest && <Summary latest={data.latest} />}
      {data?.latest && <ShadowWarnings latest={data.latest} now={clock} />}
      <Callout tone="danger" title="观察中，未验证，不是买卖指令">历史统计不代表未来；页面只记录规则的机械状态，供事后检验。不构成投资建议。</Callout>
      {/* 原生锚点跳转不一定触发自动展开，点目录时直接打开 */}
      <nav className="et-toc" aria-label="本页目录" onClick={e => {
        const href = (e.target as Element).closest('a')?.getAttribute('href')
        if (href) openFold(href.slice(1))
      }}>
        <span className="et-toc__group" role="group" aria-label="当前观察">
          <span className="et-toc__label" aria-hidden="true">当前观察</span>
          <a href="#et-shadow">当前名单</a><a href="#et-y1">朋友的规则</a>
        </span>
        <span className="et-toc__group" role="group" aria-label="历史验证">
          <span className="et-toc__label" aria-hidden="true">历史验证</span>
          <a href="#et-long">长历史检验</a><a href="#et-oos">样本外检验</a>
        </span>
        <a href="#et-more">相关</a>
      </nav>
      <PlainFold id="et-rule" title="这条规则是什么、验证到哪一步" plain="想少亏一些的买卖规则，历史检验只算部分通过，现在还在记录。">
        <div className="et-stack">
          <header className="et-intro">
            <p className="et-tag">实验 · 观察中</p>
            <h3>择时＋只认金叉</h3>
            <p>「沪深300÷红利」比值在 20 日均线上方时，MACD 金叉次日进场；在下方时不开新仓；本页冻结实验按死叉当日收盘离场。规则④的宽基执行版在死叉确认后次日开盘离场。目标是<strong>降低回撤</strong>，正在按事先写定的标准逐步检验。</p>
          </header>
          {data?.latest && <p className="et-lead">主规则看「沪深300÷红利」比值是否在 20 日均线上方（{data.latest.timing.hs300Bull === null ? '无数据' : data.latest.timing.hs300Bull ? '在上方' : '在下方'}）；对照组「创业板÷红利」{data.latest.timing.cybBull === null ? '无数据' : data.latest.timing.cybBull ? '在上方' : '在下方'}。这只是规则的机械状态，不是持仓建议。</p>}
          <ol className="et-steps" aria-label="验证进度">
            <li className="is-partial"><strong>① 长历史检验</strong><span>部分通过</span></li>
            <li className="is-running"><strong>② 影子运行 6～12 个月</strong><span>进行中</span></li>
            <li><strong>③ 是否用于牛熊周期观察</strong><span>未开始</span></li>
          </ol>
        </div>
      </PlainFold>
      {load.state === 'loading' && <div className="hold-screen" aria-hidden="true" />}
      {data && (
        <div className="et-part et-part--now" role="group" aria-labelledby="et-part-now">
          <p className="et-part__head"><strong id="et-part-now">当前观察</strong><span>影子记录，每个交易日收盘后更新；结果还在积累，不是定论</span></p>
          <PageDataFreshness checkedAt={data.generatedAt} dataLabel="影子记录截至" dataDates={[data.latest?.asOf]} researchAsOf={data.research?.generatedAt?.slice(0, 10)} />
          {data.latest ? <ShadowSection latest={data.latest} /> : <p className="et-lead">还没有影子运行记录。</p>}
          {data.history.length > 1 && (
            <PlainFold id="et-history" title="历次记录" plain={`一共记了 ${data.history.length} 次，最近一次${bullWord(data.history[data.history.length - 1].hs300Bull)}。`}>
              <TableWrap label="影子运行历次记录">
                <table className="ui-table et-rtable">
                  <thead><tr><th scope="col">截至</th><th scope="col">沪深300 比值</th><th scope="col">规则持有</th><th scope="col">完整</th></tr></thead>
                  <tbody>{[...data.history].reverse().map(h => <tr key={h.asOf}><th scope="row">{h.asOf}</th><td>{h.hs300Bull === null ? '—' : bullWord(h.hs300Bull)}</td><td>{h.hsHolding} / {h.n}</td><td>{h.complete ? '是' : `缺 ${h.missing}`}</td></tr>)}</tbody>
                </table>
              </TableWrap>
            </PlainFold>
          )}
          <Y1ParallelSection y1={data.y1Parallel} />
        </div>
      )}
      <div className="et-part et-part--hist" role="group" aria-labelledby="et-part-hist">
        <p className="et-part__head"><strong id="et-part-hist">历史验证</strong><span>历史回测与样本外检验，已定稿，不随每天的记录变化</span></p>
        {data ? (data.research ? <ResearchSection r={data.research} /> : <p className="et-lead">长历史检验结果暂缺。</p>) : null}
        <OosSection />
      </div>
      <PlainFold id="et-more" title="相关" plain="另一页的同类结论，还有这页的代码和数据。">
        <ul className="et-links">
          <li><Link to="/monitor?tab=market-cycle">牛熊周期</Link>：站内「趋势防守」规则的样本内回测，结论相近——回撤降低、没有择时能力。</li>
          <li><a href={SCRIPTS} target="_blank" rel="noreferrer">脚本与数据</a>：策略代码、回测、影子运行与冻结名单，可复跑。</li>
          <li>验证标准与进度记录在本站仓库的「投资工具优化」待办文档里。</li>
        </ul>
      </PlainFold>
    </Page>
  )
}

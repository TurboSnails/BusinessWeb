import React, { useMemo, useState } from 'react'
import { ToneBadge } from './MacroViews'
import type { Tone } from './stages'
import { niceTicks, signed } from './spread'
import { US_HORIZONS, bucketOf, channelCheck, correlation, forwardPairs, horizonLabel, percentileRank, periodAverages, quantile, realSpreads, reversionScenarios, spreadBuckets, type UsSpreadSnapshot } from './usSpread'
import { useElementWidth } from '../../hooks/useElementWidth'
import './macro.css'
import { TableWrap } from '../../components/ui'

const W0 = 720
const PAD = { l: 38, r: 44, t: 12, b: 20 }
const H1 = 260
const H2 = 150
const HS = 300
/** 约 3 年周度：不足时分位/分组/散点/通道/回归情景都没有信息量 */
const MIN_LONG_SAMPLE = 156
const RANGES = [{ id: '10y', label: '10 年', years: 10 }, { id: '20y', label: '20 年', years: 20 }, { id: 'all', label: '全部', years: 0 }] as const
type RangeId = (typeof RANGES)[number]['id']
const GROUP_NAMES = ['最低 20%', '20%–40%', '40%–60%', '60%–80%', '最高 20%']
const PERIODS = [
  { label: '1990–97', from: '1990', to: '1997' },
  { label: '1998–2002（泡沫）', from: '1998', to: '2002' },
  { label: '2003–07', from: '2003', to: '2007' },
  { label: '2009–21（零利率 / QE）', from: '2009', to: '2021' },
  { label: '2022 至今', from: '2022', to: '2099' },
]
const GROWTHS = [0.05, 0.07, 0.1] as const
const num = (v: number | undefined, d = 2, unit = ''): string => (v === undefined ? '—' : `${v.toFixed(d)}${unit}`)
const fmtR = (r: number): string => (Number.isFinite(r) ? `${r >= 0 ? '+' : ''}${r.toFixed(2)}` : '—')

function levelOf(pct: number, sinceLabel: string): { tone: Tone; label: string; text: string } {
  if (pct <= 20) return { tone: 'red', label: '样本最低 20%', text: `股票相对债券处在 ${sinceLabel}偏贵的一端。` }
  if (pct >= 80) return { tone: 'green', label: '样本最高 20%', text: `股票相对债券处在 ${sinceLabel}偏便宜的一端。` }
  return { tone: 'gray', label: '样本中间区域', text: '股票相对债券不算特别贵，也不算特别便宜。' }
}

/** 美股股债息差：全样本分位、分组后的长期收益、散点，以及把 A 股通道规则套过来的对照回测 */
export function UsSpreadView({ data }: { data: UsSpreadSnapshot }): JSX.Element {
  const [range, setRange] = useState<RangeId>('all')
  const [showBand, setShowBand] = useState(false)
  const [showReal, setShowReal] = useState(true)
  const [growth, setGrowth] = useState<(typeof GROWTHS)[number]>(0.07)
  const [hover, setHover] = useState<number | null>(null)
  const [figRef, measuredW] = useElementWidth<HTMLElement>(W0)
  const W = Math.max(300, measuredW)
  const { rows } = data
  const values = useMemo(() => rows.map(r => r[1]), [rows])
  const sorted = useMemo(() => [...values].sort((a, b) => a - b), [values])
  const buckets = useMemo(() => spreadBuckets(rows), [rows])
  const pairs1 = useMemo(() => forwardPairs(rows, 52), [rows])
  const pairs3 = useMemo(() => forwardPairs(rows, 156), [rows])
  const ey3 = useMemo(() => forwardPairs(rows, 156, r => 100 / r[3]), [rows])
  const check = useMemo(() => channelCheck(rows, data.window, data.k), [rows, data.window, data.k])
  const real = useMemo(() => realSpreads(data), [data])
  const realVals = useMemo(() => real.filter((v): v is number => v !== undefined), [real])
  const periods = useMemo(() => periodAverages(rows, real, PERIODS), [rows, real])
  const reversions = useMemo(() => (rows.length ? reversionScenarios(data, real, growth) : []), [data, real, growth, rows.length])
  const real3 = useMemo(() => {
    const pairs = pairs3.points.filter(p => real[p[2]] !== undefined)
    return { r: correlation(pairs.map(p => real[p[2]]!), pairs.map(p => p[1])), n: pairs.length, from: pairs[0] ? rows[pairs[0][2]][0] : '', to: pairs.at(-1) ? rows[pairs.at(-1)![2]][0] : '' }
  }, [pairs3, real, rows])

  const last = rows.length - 1
  if (last < 3) return <p role="alert" className="macro-muted">美股股债息差数据不足。</p>
  const now = rows[last]
  const breakAt = data.caliberBreakAt ?? data.unavailableBefore ?? rows[0]?.[0]
  const shortSample = rows.length < MIN_LONG_SAMPLE
  const sinceLabel = `${rows[0][0].slice(0, 4)} 年自有序列以来`
  const pct = percentileRank(values, now[1])
  const lv = levelOf(pct, sinceLabel)
  const longHistory = !shortSample && rows.length >= 200 && rows[0][0] < '2000'
  const cur3 = bucketOf(buckets, now[1])
  const pLines = [0.2, 0.5, 0.8].map(q => ({ q, v: quantile(sorted, q) }))
  const nowBand = check.bands[last]
  const sigma = nowBand ? (now[1] - nowBand.mid) / ((nowBand.upper - nowBand.mid) / data.k) : undefined
  const y1Row = check.rows.find(r => r.h === 52)
  const y3Row = check.rows.find(r => r.h === 156)
  const ly = data.latestYield && data.latestYield.date > now[0] ? data.latestYield : undefined
  const lr = data.latestReal && data.latestReal.date > now[0] ? data.latestReal : undefined
  const realNow = real[last]
  const realFirst = real.findIndex(v => v !== undefined)
  const realPct = realNow === undefined ? undefined : percentileRank(realVals, realNow)
  const tipsNow = realNow === undefined ? undefined : 100 / now[3] - realNow

  if (shortSample) {
    return (
      <div className="macro-stack">
        <section className="macro-hero" aria-label="当前位置">
          <div className="macro-hero__head">
            <span className="macro-muted">100 ÷ 标普500 Forward PE − 10 年期美债收益率 · 截至 {now[0]}</span>
            <span className="macro-muted">样本不足</span>
          </div>
          <h2 className="macro-hero__name">{now[1].toFixed(2)}<small className="macro-spread__unit"> 个百分点</small></h2>
          <p className="macro-hero__summary">
            自有 Forward PE 序列自 {breakAt ?? rows[0][0]} 起才可再分发，目前只有 {rows.length} 周（需约 {MIN_LONG_SAMPLE} 周才给分位、分组与回归情景）。当前只展示最新读数，不给分位徽章与长历史对照。
          </p>
          <dl className="macro-spread__stats">
            <div><dt>Forward PE</dt><dd>{now[3].toFixed(1)}</dd></div>
            <div><dt>盈利收益率</dt><dd>{(100 / now[3]).toFixed(2)}%</dd></div>
            <div><dt>10 年期美债</dt><dd>{now[4].toFixed(2)}%</dd></div>
            <div><dt>标普500</dt><dd>{now[2].toFixed(0)}</dd></div>
          </dl>
          {realNow !== undefined && <p className="macro-hero__summary">扣除通胀后的息差（盈利收益率 − TIPS）为 <b>{realNow.toFixed(2)}</b> 个百分点；TIPS 实际利率 {num(tipsNow, 2, '%')}。</p>}
          {(ly || lr) && <p className="macro-muted macro-spread__note">Forward PE 序列只更新到 {now[0]}；{ly && `10 年期美债最新为 ${ly.value.toFixed(2)}%（${ly.date}）`}{ly && lr && '，'}{lr && `TIPS 实际利率最新为 ${lr.value.toFixed(2)}%（${lr.date}）`}，没有同期 PE，不拼进序列。</p>}
          {breakAt && (
            <p className="macro-muted macro-spread__note" role="note">
              {breakAt} 之前的终端授权 Forward PE 历史不可用（接口声明 display only、禁止再分发，本站已撤下）。当前序列为 History of Market 自算 FY1/FY2 混合预期，与旧终端序列口径不同、不拼接。
              {data.caliberNote ? ` ${data.caliberNote}` : ''}
            </p>
          )}
        </section>
        <section className="macro-card">
          <h3>数据</h3>
          <p className="macro-muted">{data.sourceNote}。快照生成于 {data.generatedAt.slice(0, 10)}，更新命令：<code>npm run spread:us-update</code>（先跑 <code>npm run index:update</code> 才能拿到新的 Forward PE）。</p>
        </section>
      </div>
    )
  }

  // —— 走势图 ——
  const years = RANGES.find(r => r.id === range)!.years
  const cut = years ? `${Number(now[0].slice(0, 4)) - years}${now[0].slice(4)}` : ''
  const i0 = years ? Math.max(0, rows.findIndex(r => r[0] >= cut)) : 0
  const n = last - i0
  const x = (i: number): number => PAD.l + ((i - i0) / Math.max(1, n)) * (W - PAD.l - PAD.r)
  const idx = Array.from({ length: n + 1 }, (_, k) => i0 + k)
  let sLo = Infinity, sHi = -Infinity, pLo = Infinity, pHi = -Infinity
  for (const i of idx) {
    const b = check.bands[i], [, s, p] = rows[i]
    const rv = showReal ? real[i] ?? s : s
    sLo = Math.min(sLo, s, rv, showBand && b ? b.lower : s); sHi = Math.max(sHi, s, rv, showBand && b ? b.upper : s)
    pLo = Math.min(pLo, p); pHi = Math.max(pHi, p)
  }
  const sPad = (sHi - sLo) * 0.08, sA = sLo - sPad, sB = sHi + sPad
  const y1 = (v: number): number => PAD.t + ((sB - v) / (sB - sA)) * (H1 - PAD.t - PAD.b)
  const lA = Math.log(pLo) - 0.05, lB = Math.log(pHi) + 0.05
  const y2 = (v: number): number => PAD.t + ((lB - Math.log(v)) / (lB - lA)) * (H2 - PAD.t - PAD.b)
  const priceTicks = [100, 200, 500, 1000, 2000, 4000, 8000, 16000].filter(v => Math.log(v) >= lA && Math.log(v) <= lB)
  const line = (get: (i: number) => number | undefined, y: (v: number) => number): string => {
    let d = '', pen = false
    for (const i of idx) { const v = get(i); if (v === undefined) { pen = false; continue } d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`; pen = true }
    return d
  }
  const withBand = idx.filter(i => check.bands[i])
  const area = showBand && withBand.length
    ? `${withBand.map((i, k) => `${k ? 'L' : 'M'}${x(i).toFixed(1)},${y1(check.bands[i]!.upper).toFixed(1)}`).join('')}${[...withBand].reverse().map(i => `L${x(i).toFixed(1)},${y1(check.bands[i]!.lower).toFixed(1)}`).join('')}Z`
    : ''
  const span = n / 52
  const yearTicks: [number, string][] = []
  for (let i = i0 + 1; i <= last; i++) {
    const y = rows[i][0].slice(0, 4)
    if (y !== rows[i - 1][0].slice(0, 4) && Number(y) % (span > 24 ? 5 : span > 12 ? 2 : 1) === 0) yearTicks.push([i, y])
  }
  const cur = hover ?? last
  const onMove = (e: React.PointerEvent<SVGSVGElement>): void => {
    const box = e.currentTarget.getBoundingClientRect()
    const rel = ((e.clientX - box.left) / box.width) * W
    setHover(Math.max(i0, Math.min(last, Math.round(i0 + ((rel - PAD.l) / (W - PAD.l - PAD.r)) * n))))
  }
  const xAxis = (H: number): JSX.Element[] => yearTicks.map(([i, label]) => <text key={label} className="macro-long__label" x={x(i)} y={H - 5} textAnchor="middle">{label}</text>)

  // —— 散点：息差 vs 3 年后年化收益 ——
  const pts = pairs3.points
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1])
  const qa = Math.min(...xs, now[1]) - 0.3, qb = Math.max(...xs, now[1]) + 0.3
  const ra = Math.min(...ys) - 2, rb = Math.max(...ys) + 2
  const sx = (v: number): number => PAD.l + ((v - qa) / (qb - qa)) * (W - PAD.l - PAD.r)
  const sy = (v: number): number => PAD.t + ((rb - v) / (rb - ra)) * (HS - PAD.t - PAD.b - 10)

  return (
    <div className="macro-stack">
      <section className={`macro-hero${lv.tone === 'gray' ? '' : ` macro-hero--${lv.tone}`}`} aria-label="当前位置">
        <div className="macro-hero__head">
          <span className="macro-muted">100 ÷ 标普500 Forward PE − 10 年期美债收益率 · 截至 {now[0]}</span>
          <ToneBadge tone={lv.tone} label={lv.label} />
        </div>
        <h2 className="macro-hero__name">{now[1].toFixed(2)}<small className="macro-spread__unit"> 个百分点</small></h2>
        <p className="macro-hero__summary">{sinceLabel}只有 {pct.toFixed(0)}% 的周份息差不高于现在。{lv.text}</p>
        <dl className="macro-spread__stats">
          <div><dt>Forward PE</dt><dd>{now[3].toFixed(1)}</dd></div>
          <div><dt>盈利收益率</dt><dd>{(100 / now[3]).toFixed(2)}%</dd></div>
          <div><dt>10 年期美债</dt><dd>{now[4].toFixed(2)}%</dd></div>
          <div><dt>标普500</dt><dd>{now[2].toFixed(0)}</dd></div>
        </dl>
        {realNow !== undefined && realPct !== undefined && <p className="macro-hero__summary">换成实际口径（盈利收益率 − 10 年期 TIPS 实际利率 {num(tipsNow, 2, '%')}）是 <b>{realNow.toFixed(2)}</b> 个百分点，在 {rows[realFirst][0].slice(0, 4)} 年以来排在 {realPct.toFixed(0)}% 分位：扣掉通胀的影响之后，股票多拿的补偿依然很薄。</p>}
        {(ly || lr) && <p className="macro-muted macro-spread__note">Forward PE 序列只更新到 {now[0]}；{ly && `10 年期美债最新为 ${ly.value.toFixed(2)}%（${ly.date}）`}{ly && lr && '，'}{lr && `TIPS 实际利率最新为 ${lr.value.toFixed(2)}%（${lr.date}）`}，没有同期 PE，不拼进序列。</p>}
        {breakAt && (
          <p className="macro-muted macro-spread__note" role="note">
            {breakAt} 之前的终端授权 Forward PE 历史不可用（接口声明 display only、禁止再分发，本站已撤下）。当前序列为 History of Market 自算 FY1/FY2 混合预期，与旧终端序列口径不同、不拼接。
            {data.caliberNote ? ` ${data.caliberNote}` : ''}
          </p>
        )}
      </section>

      <section className="macro-card" aria-label="走势">
        <figure className="macro-long macro-spread__figure" ref={figRef}>
          <div className="macro-long__bar" role="group" aria-label="美股股债息差时间范围">
            {RANGES.map(r => <button key={r.id} type="button" className={`macro-long__tab${range === r.id ? ' is-on' : ''}`} aria-pressed={range === r.id} onClick={() => { setRange(r.id); setHover(null) }}>{r.label}</button>)}
            <button type="button" className={`macro-long__tab${showReal ? ' is-on' : ''}`} aria-pressed={showReal} onClick={() => setShowReal(v => !v)}>显示扣除通胀后的息差</button>
            <button type="button" className={`macro-long__tab${showBand ? ' is-on' : ''}`} aria-pressed={showBand} onClick={() => setShowBand(v => !v)}>叠加 A 股式通道</button>
            <span className="macro-long__pct">{rows[cur][0]} · 息差 {rows[cur][1].toFixed(2)} · PE {rows[cur][3].toFixed(1)} · 10Y {rows[cur][4].toFixed(2)}%{real[cur] !== undefined && ` · 扣通胀 ${real[cur]!.toFixed(2)}`} · 标普 {rows[cur][2].toFixed(0)}</span>
          </div>
          <h3 className="macro-h3">息差（百分点）与全样本分位线</h3>
          <svg viewBox={`0 0 ${W} ${H1}`} role="img" onPointerMove={onMove} onPointerLeave={() => setHover(null)}
            aria-label={`美股股债息差 ${rows[i0][0].slice(0, 4)} 年至今走势，最新 ${now[1].toFixed(2)}，处在全样本 ${pct.toFixed(0)}% 分位`}>
            {niceTicks(sA, sB, 5).map(v => <g key={v}><line className="macro-spark__threshold" x1={PAD.l} x2={W - PAD.r} y1={y1(v)} y2={y1(v)} /><text className="macro-long__label" x={PAD.l - 5} y={y1(v) + 3.5} textAnchor="end">{v.toFixed(0)}</text></g>)}
            {xAxis(H1)}
            {area && <path className="macro-spread__band" d={area} />}
            {showBand && <path className="macro-spread__rail" d={line(i => check.bands[i]?.mid, y1)} strokeDasharray="4 3" />}
            {pLines.map(p => <g key={p.q}><line className="macro-spread__pct" x1={PAD.l} x2={W - PAD.r} y1={y1(p.v)} y2={y1(p.v)} /><text className="macro-long__label" x={W - PAD.r + 5} y={y1(p.v) + 3.5}>{p.q * 100}%</text></g>)}
            {showReal && <path className="macro-spread__real" d={line(i => real[i], y1)} />}
            <path className="macro-spread__line" d={line(i => rows[i][1], y1)} />
            {breakAt && i0 === 0 && (
              <g aria-label={`口径断点 ${breakAt}`}>
                <line className="macro-spark__cross" x1={x(i0)} x2={x(i0)} y1={PAD.t} y2={H1 - PAD.b} strokeDasharray="3 3" />
                <text className="macro-long__label" x={x(i0) + 4} y={PAD.t + 12}>自有序列起点 {breakAt}</text>
              </g>
            )}
            {hover !== null && <line className="macro-spark__cross" x1={x(hover)} x2={x(hover)} y1={PAD.t} y2={H1 - PAD.b} />}
            {showReal && real[cur] !== undefined && <circle className="macro-spread__realdot" cx={x(cur)} cy={y1(real[cur]!)} r={3.5} />}
            <circle className="macro-spark__dot" cx={x(cur)} cy={y1(rows[cur][1])} r={4} />
          </svg>
          <h3 className="macro-h3 macro-spread__sub">标普500（对数坐标）</h3>
          <svg viewBox={`0 0 ${W} ${H2}`} role="img" onPointerMove={onMove} onPointerLeave={() => setHover(null)} aria-label={`标普500 同期走势，最新 ${now[2].toFixed(0)}`}>
            {priceTicks.map(v => <g key={v}><line className="macro-spark__threshold" x1={PAD.l} x2={W - PAD.r} y1={y2(v)} y2={y2(v)} /><text className="macro-long__label" x={PAD.l - 5} y={y2(v) + 3.5} textAnchor="end">{v}</text></g>)}
            {xAxis(H2)}
            <path className="macro-spark__line" d={line(i => rows[i][2], y2)} />
            {hover !== null && <line className="macro-spark__cross" x1={x(hover)} x2={x(hover)} y1={PAD.t} y2={H2 - PAD.b} />}
            <circle className="macro-long__mark" cx={x(cur)} cy={y2(rows[cur][2])} r={4} />
          </svg>
          <figcaption className="macro-muted macro-spread__legend">
            <span><svg width="18" height="8" aria-hidden="true"><line className="macro-spread__line" x1="0" y1="4" x2="18" y2="4" /></svg>息差（对名义 10 年期）</span>
            {showReal && <span><svg width="18" height="8" aria-hidden="true"><line className="macro-spread__real" x1="0" y1="4" x2="18" y2="4" /></svg>扣除通胀后的息差（盈利收益率 − TIPS 实际利率，2003 年起）</span>}
            <span><svg width="18" height="8" aria-hidden="true"><line className="macro-spread__pct" x1="0" y1="4" x2="18" y2="4" /></svg>{longHistory ? '1990 年以来' : '自有序列'} 20% / 50% / 80% 分位</span>
            {showBand && <span><svg width="18" height="10" aria-hidden="true"><rect className="macro-spread__band" width="18" height="10" /></svg>{data.window} 周 ±{data.k} 倍标准差通道</span>}
          </figcaption>
        </figure>
      </section>

      <section className="macro-card" aria-label="回到中位数">
        <h3>如果回到历史中位数，离现在有多远</h3>
        <p className="macro-muted">息差 = 盈利收益率 − 利率，要回到中位数有三条路：指数下跌、利率下降，或者价格横着走、等盈利增长把 PE 消化掉。下表分别算出每条路要走多远（以 {now[0]} 的 PE {now[3].toFixed(1)}、10 年期 {now[4].toFixed(2)}% 为起点，假设 Forward EPS 不变）。</p>
        <div className="macro-long__bar" role="group" aria-label="假设的盈利年增速">
          <span className="macro-muted">横盘消化时假设盈利年增</span>
          {GROWTHS.map(g => <button key={g} type="button" className={`macro-long__tab${growth === g ? ' is-on' : ''}`} aria-pressed={growth === g} onClick={() => setGrowth(g)}>{Math.round(g * 100)}%</button>)}
        </div>
        <TableWrap label="回归中位数情景" className="macro-table-wrap">
          <table className="macro-table macro-val">
            <thead><tr><th>回到哪个中位数</th><th className="macro-val__n">中位数</th><th className="macro-val__n">对应 PE</th><th className="macro-val__n">① 利率不变，指数需要</th><th className="macro-val__n">② 价格不变，利率需降到</th><th className="macro-val__n">③ 价格横盘，需要</th></tr></thead>
            <tbody>
              {reversions.map(r => (
                <tr key={r.label}>
                  <td>{r.label}</td>
                  <td className="macro-val__n">{r.unit === 'pp' ? `${r.median.toFixed(2)} 个百分点` : `${r.median.toFixed(1)} 倍`}</td>
                  <td className="macro-val__n">{r.targetPe.toFixed(1)}</td>
                  <td className="macro-val__n"><b>{signed(r.priceChange)}</b></td>
                  <td className="macro-val__n">{r.rateNeeded === undefined ? '—' : `${r.rateName} ${r.rateNeeded.toFixed(2)}%`}</td>
                  <td className="macro-val__n">{r.years > 0 ? `${r.years.toFixed(1)} 年` : '已在中位数之上'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
        <ul>
          <li><b>这是"距离"，不是"预测"：</b>均值回归不是必然。1990 年代息差长期低于全样本中位数，标普照样大涨；现实中也常常是三条路混着走，比如跌一些、利率降一些、盈利再涨一些。</li>
          <li><b>中位数取哪段很关键：</b>全样本中位数被 2009–21 年零利率期抬高了，所以名义和扣除通胀两种口径都另给了"零利率之前"的中位数；扣除通胀的口径还给了 2022 年以来本轮高利率期自己的中位数。同一个指标，锚点不同，算出来的距离可以从个位数到三成多。</li>
          <li><b>没算进去的：</b>Forward EPS 本身会被上调或下调；跌价那一列是"今天立刻回到中位数"的瞬时距离，没有算分红。{ly && `10 年期已经升到 ${ly.value.toFixed(2)}%（${ly.date}），如果 PE 没变，距离会比表里更远。`}</li>
        </ul>
      </section>

      <section className="macro-card" aria-label="实际口径">
        <h3>扣除通胀后的息差（实际口径）：盈利收益率 − 10 年期 TIPS 实际利率</h3>
        <p className="macro-muted">盈利收益率（PE 的倒数）对应的是会随通胀增长的企业盈利，更接近实际回报；名义国债利率里含了通胀补偿。拿两者直接相减，通胀高、利率高的年份息差会被压低。换成 TIPS 实际利率，就把"利率高只是因为通胀高"这部分扣掉了。TIPS 是美国的通胀保值国债，本金随通胀调整，它的收益率就是扣掉通胀后的真实利率。</p>
        <TableWrap label="实际口径息差" className="macro-table-wrap">
          <table className="macro-table macro-val">
            <thead><tr><th>时期</th><th className="macro-val__n">名义息差</th><th className="macro-val__n">实际口径</th><th className="macro-val__n">10 年期美债</th><th className="macro-val__n">Forward PE</th></tr></thead>
            <tbody>
              {periods.map(p => <tr key={p.label}><td>{p.label}</td><td className="macro-val__n">{num(p.spread)}</td><td className="macro-val__n">{num(p.real)}</td><td className="macro-val__n">{num(p.y10, 2, '%')}</td><td className="macro-val__n">{num(p.pe, 1)}</td></tr>)}
              <tr className="macro-spread__now"><td><b>现在（{now[0]}）</b></td><td className="macro-val__n"><b>{now[1].toFixed(2)}</b></td><td className="macro-val__n"><b>{num(realNow)}</b></td><td className="macro-val__n"><b>{now[4].toFixed(2)}%</b></td><td className="macro-val__n"><b>{now[3].toFixed(1)}</b></td></tr>
            </tbody>
          </table>
        </TableWrap>
        <ul>
          <li><b>名义口径看，现在低是"利率回到正常"的结果：</b>2009–21 年零利率把息差撑到 4 以上，那段才是例外；1990 年代息差长期为负，美股照样大涨。</li>
          <li><b>实际口径看，补偿确实很薄：</b>现在 {num(realNow)}，处在 {rows[realFirst]?.[0].slice(0, 4)} 年以来 {realPct === undefined ? '—' : realPct.toFixed(0)}% 分位。TIPS 实际利率 {num(tipsNow, 2, '%')}，是 2008 年以来的高位，债券是真的变得有吸引力了，不只是通胀推高了名义利率。</li>
          <li><b>同样低，构成不同：</b>1990 年代是利率高、PE 低（约 16 倍），之后还有 30 年利率下行的顺风；现在是利率高、PE 也高（约 20 倍）。要让息差修复，需要利率回落或盈利高增长，两者都没有时，只能靠 PE 下降。</li>
          <li><b>证据强度：</b>实际口径与 3 年后年化收益的相关系数 {fmtR(real3.r)}（{real3.from.slice(0, 4)}–{real3.to.slice(0, 4)} 年起点，{real3.n} 周）。样本只有 20 年左右、真正独立的 3 年段不到 10 段，只能当参考，不能当规律。</li>
        </ul>
      </section>

      <section className="macro-card" aria-label="分组收益">
        <h3>按息差高低分五组，之后标普500 的表现</h3>
        <p className="macro-muted">把 1990 年以来每一周按当周息差从低到高平均分成五组，统计每组之后的年化涨跌（价格指数，不含分红）。粗体是现在所在的组。</p>
        <TableWrap label="息差分组收益统计" className="macro-table-wrap">
          <table className="macro-table macro-val">
            <thead><tr><th>息差分组</th><th className="macro-val__n">区间（百分点）</th>{US_HORIZONS.map(h => <th key={h} className="macro-val__n">{horizonLabel(h)}后年化</th>)}<th className="macro-val__n">3 年后上涨占比</th></tr></thead>
            <tbody>
              {buckets.map(b => {
                const on = b.index === cur3
                const cell = (s: React.ReactNode): React.ReactNode => (on ? <b>{s}</b> : s)
                return (
                  <tr key={b.index} className={on ? 'macro-spread__now' : undefined}>
                    <td>{cell(GROUP_NAMES[b.index])}{on && <span className="macro-muted">（现在）</span>}</td>
                    <td className="macro-val__n">{cell(`${b.lo.toFixed(2)} ~ ${b.hi.toFixed(2)}`)}</td>
                    {b.stats.map((s, c) => <td key={c} className="macro-val__n">{cell(signed(s.mean))}</td>)}
                    <td className="macro-val__n">{cell(b.stats.at(-1)?.win === undefined ? '—' : `${b.stats.at(-1)!.win!.toFixed(0)}%`)}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </TableWrap>
      </section>

      <section className="macro-card" aria-label="散点">
        <h3>息差与 3 年后年化收益</h3>
        <p className="macro-muted">每个点是一周。相关系数：息差对 1 年后 {fmtR(pairs1.r)}，对 3 年后 {fmtR(pairs3.r)}；只看盈利收益率（PE 倒数）对 3 年后 {fmtR(ey3.r)}。竖线是现在的息差。</p>
        <svg viewBox={`0 0 ${W} ${HS}`} role="img" aria-label={`散点图：息差与 3 年后年化收益，相关系数 ${fmtR(pairs3.r)}`}>
          {niceTicks(ra, rb, 5).map(v => <g key={v}><line className="macro-spark__threshold" x1={PAD.l} x2={W - PAD.r} y1={sy(v)} y2={sy(v)} /><text className="macro-long__label" x={PAD.l - 5} y={sy(v) + 3.5} textAnchor="end">{v}%</text></g>)}
          {niceTicks(qa, qb, 6).map(v => <text key={v} className="macro-long__label" x={sx(v)} y={HS - 5} textAnchor="middle">{v}</text>)}
          <line className="macro-spread__rail" x1={PAD.l} x2={W - PAD.r} y1={sy(0)} y2={sy(0)} />
          {pts.map(p => <circle key={p[2]} className="macro-spread__dot" cx={sx(p[0])} cy={sy(p[1])} r={2.2} />)}
          <line className="macro-spread__nowline" x1={sx(now[1])} x2={sx(now[1])} y1={PAD.t} y2={HS - PAD.b - 10} />
          <text className="macro-long__label" x={sx(now[1]) + 4} y={PAD.t + 10}>现在 {now[1].toFixed(2)}</text>
        </svg>
        <p className="macro-muted">横轴：息差（百分点）；纵轴：之后 3 年标普500 年化涨跌。</p>
      </section>

      <section className="macro-card" aria-label="通道对照">
        <h3>对照：把 A 股的通道规则原样套到美股</h3>
        <p className="macro-muted">同样用约 750 个交易日（{data.window} 周）均值 ±{data.k} 倍标准差，相隔不到 4 周的触轨算一次。上轨触发 {check.ups.length} 次，下轨触发 {check.downs.length} 次。表中是之后的平均涨跌（未年化）。</p>
        <TableWrap label="通道规则对照" className="macro-table-wrap">
          <table className="macro-table macro-val">
            <thead><tr><th>之后</th><th className="macro-val__n">触及上轨（"便宜"）</th><th className="macro-val__n">跌破下轨（"贵"）</th><th className="macro-val__n">平时任意一周</th></tr></thead>
            <tbody>
              {check.rows.map(r => (
                <tr key={r.h}>
                  <td>{horizonLabel(r.h)}</td>
                  <td className="macro-val__n">{signed(r.up)} <span className="macro-muted">（涨 {r.upWin}/{r.upN}）</span></td>
                  <td className="macro-val__n">{signed(r.down)} <span className="macro-muted">（涨 {r.downWin}/{r.downN}）</span></td>
                  <td className="macro-val__n macro-muted">{signed(r.base)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
        <p className="macro-muted">
          触及上轨的日期：{check.ups.map(i => rows[i][0]).join('、') || '无'}。<br />
          跌破下轨的日期：{check.downs.map(i => rows[i][0]).join('、') || '无'}。<br />
          {nowBand && sigma !== undefined && <>现在按通道看偏离中轨 {sigma >= 0 ? '+' : ''}{sigma.toFixed(2)} 倍标准差，处在通道内；按全样本看却在 {pct.toFixed(0)}% 分位。窗口跟着最近 3 年移动，把"长期偏低"当成了新常态。</>}
        </p>
      </section>

      <section className="macro-card">
        <h3>为什么美股不用通道，改看分位和长期收益</h3>
        <ul>
          <li><b>回测结果：</b>触及上轨之后 1 年平均 {signed(y1Row?.up)}，低于平时的 {signed(y1Row?.base)}（上涨 {y1Row?.upWin}/{y1Row?.upN} 次）；3 年平均 {signed(y3Row?.up)}，和平时的 {signed(y3Row?.base)} 差不多。2007 年底到 2008 年连续触发上轨，之后一年标普跌了 17%～40%。跌破下轨之后 1 年平均 {signed(y1Row?.down)}，也没有更容易下跌，2022–2023 年几次跌破后一年反而涨了 15%～22%。两条轨都不能当买卖信号。</li>
          <li><b>原因一，美股盈利周期性强：</b>Forward PE 用的是分析师预测，衰退初期预测还没下调，PE 看着便宜（2008 年只有 12～14 倍），息差被抬高，实际是价值陷阱。沪深300 银行权重高，盈利相对平稳，这个问题小得多。</li>
          <li><b>原因二，美债利率有长期趋势：</b>10 年期从 1990 年的 8% 一路降到 2020 年的 1% 以下，又回到 4% 以上。息差的大部分波动来自利率换挡，不是股票本身贵贱。这也是"美联储模型"常被批评的地方：盈利收益率是实际量，国债收益率是名义量，通胀变化时两者不可比。上面的「实际口径」就是对这个问题的修正。</li>
          <li><b>原因三，滚动窗口会适应新常态：</b>3 年窗口的通道会跟着息差整体漂移。息差长期处在低位时，通道也一起下移，结果显示"中轨附近"，看不出风险。打开图上的"叠加 A 股式通道"可以直接看到。</li>
          <li><b>还剩下的用处：</b>息差水平对 1 年后的涨跌几乎没有解释力（相关系数 {fmtR(pairs1.r)}），对 3 年后的年化收益有一定参考（{fmtR(pairs3.r)}，只看 PE 倒数是 {fmtR(ey3.r)}）。分组表里最低一档 1 年内照样可能大涨（1995–1999 年泡沫期），但 3 年后的表现明显最差。所以这里只把它当慢变量：看现在处在历史哪一档、那一档过去 3 年的平均表现，不给买卖时点。</li>
          <li><b>局限：</b>分位和分组用的是全样本，包含了"未来"数据，只能描述历史，不能当实时可得的规则；3 年前瞻收益的样本大量重叠，真正独立的观测只有十来段，相关系数看着比实际更可靠；1990–1997 年的 Forward PE 只有季度数据，按周计数的分位和分组里这段权重偏小，结论更偏向 1998 年以后；指数不含分红（年化少约 1.5～2 个百分点）；Forward PE 与 A 股版的 TTM PE 口径不同，两边数值不能直接比较。</li>
          <li><b>数据：</b>{data.sourceNote}。快照生成于 {data.generatedAt.slice(0, 10)}，更新命令：<code>npm run spread:us-update</code>（先跑 <code>npm run index:update</code> 才能拿到新的 Forward PE）。</li>
        </ul>
      </section>
    </div>
  )
}

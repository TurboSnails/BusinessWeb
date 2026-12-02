// 作者持仓区的「仓位控制建议」：一、半凯利 + 仓位硬上限（逐只算，套档位、主题、组合三道上限）；二、彼得·林奇真实的仓位配置。
// 只给参考上限，不是买卖指令。事实与引文只用 docs/research/position-sizing-2026-12-02/SOURCES.md 核对过的内容。
// 胜率是访客的主观输入，连同手填的赔率只存在组件状态和本机浏览器（localStorage，读写失败就只在本次有效）。
import React, { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { companyPath } from '../../../data/siteMap'
import { isCashRow } from '../tracking'
import { priceSymbolOf } from '../volatility'
import type { PlanDocument } from '../types'
import { loadHoldingResearch, type HoldingResearch } from '../holdingResearch'
import {
  breakEvenWinRate,
  LYNCH_FUND_MIX,
  oddsFromScenarios,
  sizePositions,
  UNCLASSIFIED,
  weightsByClass,
  type Odds,
  type SizingInput,
} from '../positionSizing'
import { useStressCheck } from './StressSection'

export type SizingLine = { code: string; name: string; theme: string; label: string; target: number; kind?: 'crypto' }

const STORE_KEY = 'ip-position-sizing-v1'
type Stored = { p: Record<string, number>; b: Record<string, number> }
const EMPTY: Stored = { p: {}, b: {} }

function readStored(): Stored {
  try {
    const raw = localStorage.getItem(STORE_KEY)
    if (!raw) return EMPTY
    const v = JSON.parse(raw) as Partial<Stored>
    const clean = (o: unknown): Record<string, number> => {
      const out: Record<string, number> = {}
      if (o && typeof o === 'object') for (const [k, n] of Object.entries(o)) if (typeof n === 'number' && Number.isFinite(n)) out[k] = n
      return out
    }
    return { p: clean(v.p), b: clean(v.b) }
  } catch {
    return EMPTY
  }
}
function writeStored(s: Stored): void {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(s))
  } catch {
    // 浏览器存储不可用：只在本次打开期间有效
  }
}

const pct = (n: number | null | undefined): string => (n == null ? '—' : `${(n * 100).toFixed(1)}%`)
const pct0 = (n: number): string => `${Math.round(n * 100)}%`
const num2 = (n: number): string => (n >= 10 ? n.toFixed(1) : n.toFixed(2))
const signedInt = (n: number): string => (n < 0 ? `−${Math.abs(n)}` : String(n))
const price = (n: number | null): string => (n == null ? '—' : String(Number(n.toFixed(2))))

/** 当前占比：股数 × 最新复权收盘价；没有价格的按成本；现金按金额。返回占比与价格日期 */
function currentWeights(doc: PlanDocument, book: Record<string, { dates: readonly string[]; adjClose: readonly number[] }>): {
  byLabel: Map<string, number>
  asOf: string | null
  costOnly: string[]
} {
  const values: [string, number][] = []
  const costOnly: string[] = []
  let asOf: string | null = null
  for (const r of doc.research) {
    const amount = Number(r.holding?.amount ?? NaN)
    if (isCashRow(r)) {
      if (Number.isFinite(amount)) values.push([r.label, amount])
      continue
    }
    const sym = priceSymbolOf(r)
    const ser = sym ? book[sym] : undefined
    const shares = Number(r.holding?.shares ?? NaN)
    if (ser && ser.adjClose.length && Number.isFinite(shares)) {
      values.push([r.label, shares * ser.adjClose[ser.adjClose.length - 1]])
      const d = ser.dates[ser.dates.length - 1]
      if (!asOf || d > asOf) asOf = d
    } else if (Number.isFinite(amount)) {
      values.push([r.label, amount])
      costOnly.push(r.label.split(' ')[0])
    }
  }
  const total = values.reduce((s, [, v]) => s + v, 0)
  return { byLabel: new Map(values.map(([k, v]) => [k, total > 0 ? v / total : 0])), asOf, costOnly }
}

/** 利润增速为负、收入却在较快增长：林奇分类可能被利润口径带偏，标出来但不改数据 */
const oddClass = (l: HoldingResearch['lynch']): boolean => !!l && l.g != null && l.g < 0 && l.rg != null && l.rg > 15

export function PositionSizingSection({
  doc,
  lines,
  themeCap,
  drawdownLine,
  loadResearch = loadHoldingResearch,
}: {
  doc: PlanDocument
  lines: readonly SizingLine[]
  /** 主题上限（占组合，0~1） */
  themeCap: number
  drawdownLine: number
  loadResearch?: (codes: readonly string[]) => Promise<Record<string, HoldingResearch>>
}): JSX.Element {
  const { line, prices } = useStressCheck(doc, drawdownLine)
  const [research, setResearch] = useState<Record<string, HoldingResearch> | null | undefined>(undefined)
  const [stored, setStored] = useState<Stored>(readStored)
  const [bDraft, setBDraft] = useState<Record<string, string>>(() => {
    const s = readStored()
    return Object.fromEntries(Object.entries(s.b).map(([k, v]) => [k, String(v)]))
  })
  const codes = useMemo(() => lines.map(l => l.code), [lines])

  useEffect(() => {
    let alive = true
    loadResearch(codes).then(
      r => alive && setResearch(r),
      () => alive && setResearch(null),
    )
    return () => {
      alive = false
    }
  }, [codes, loadResearch])

  const update = (next: Stored): void => {
    setStored(next)
    writeStored(next)
  }
  const setP = (code: string, raw: string): void => {
    const n = Number(raw)
    if (!Number.isFinite(n) || raw.trim() === '') return
    update({ ...stored, p: { ...stored.p, [code]: Math.min(99, Math.max(1, Math.round(n))) } })
  }
  const setB = (code: string, raw: string): void => {
    setBDraft(d => ({ ...d, [code]: raw }))
    const n = Number(raw)
    const b = { ...stored.b }
    if (raw.trim() !== '' && Number.isFinite(n) && n > 0) b[code] = n
    else delete b[code]
    update({ ...stored, b })
  }

  const weights = currentWeights(doc, prices.book)
  // 组合层上限：最深一次历史情景要守住回撤线时，股票 + 加密合计约需不超过的比例；已在线内则不另设
  const portfolioCap = line ? line.riskyShareForLine : null
  const odds: Record<string, Odds> = {}
  for (const l of lines) {
    const sc = research?.[l.code]?.scenario
    odds[l.code] = l.kind === 'crypto'
      ? { ok: false, reason: '不是公司，没有研究页情景' }
      : !sc
        ? { ok: false, reason: research === undefined ? '研究数据载入中' : '站内没有这家公司的研究页情景' }
        : oddsFromScenarios(sc.price, sc.bear, sc.base)
  }
  const inputs: SizingInput[] = lines.map(l => {
    const o = odds[l.code]
    return {
      code: l.code,
      theme: l.theme,
      tierCap: l.target / 100,
      weight: weights.byLabel.get(l.label) ?? null,
      b: o.ok ? o.b : stored.b[l.code] ?? null,
      p: (stored.p[l.code] ?? 50) / 100,
    }
  })
  const sized = sizePositions(inputs, { themeCap, portfolioCap })
  const overCount = sized.rows.filter(r => r.status === 'over').length
  const priceDate = Object.values(research ?? {}).map(r => r.scenario?.priceDate).filter((d): d is string => !!d).sort().pop()

  // 林奇类别
  const classOf = (code: string): string | null => research?.[code]?.lynch?.t ?? null
  const classWeights = weightsByClass(lines.map(l => ({ code: l.code, cls: classOf(l.code), weight: weights.byLabel.get(l.label) ?? null })))
  const odd = lines.filter(l => oddClass(research?.[l.code]?.lynch ?? null))
  const biggest = lines
    .map(l => ({ l, w: weights.byLabel.get(l.label) ?? 0 }))
    .sort((a, b) => b.w - a.w)[0]
  const fast = classWeights.find(c => c.cls === '快速增长型')
  const stalwart = classWeights.find(c => c.cls === '稳健型')
  const unclassified = classWeights.find(c => c.cls === UNCLASSIFIED)

  return (
    <section className="ip-sizing" aria-labelledby="ip-sizing-title">
      <h2 id="ip-sizing-title" className="ip-h2">
        仓位控制建议
      </h2>
      <p className="ip-muted">
        两部分：一、用半凯利算每只的参考上限，再套上档位、主题和组合三道硬上限；二、彼得·林奇实际怎么配仓位。这里只给参考上限，不是买卖指令；仓位由作者自己决定。
      </p>

      <h3 className="ip-h3">一、半凯利 + 仓位硬上限</h3>
      <ul className="ip-sizing-steps">
        <li>
          赔率 b =（基准情景价 − 现价）÷（现价 − 悲观情景价），取自本站公司研究页
          {priceDate ? `（现价为 ${priceDate} 行情）` : ''}。这是把三情景压成「涨到基准」「跌到悲观」两种结果的粗算。
        </li>
        <li>
          胜率 p 是<strong>你的主观判断，不是统计结果</strong>，默认 50%，每只可改；只存在这台设备的浏览器里。
        </li>
        <li>全凯利 f* = p − (1 − p) ÷ b，算出负数记为 0（不下注）；半凯利 = f* ÷ 2。</li>
        <li>
          硬上限取最小：档位目标（第一档 14% …）；主题上限 {pct0(themeCap)}（同主题的持仓合计）；组合上限
          {portfolioCap != null
            ? ` ${pct0(portfolioCap)}——按上面压力测试最深一次粗算，股票和加密资产合计不超过这个比例，回撤才大致守住 ${pct0(drawdownLine)} 线`
            : line
              ? `：各历史情景都在 ${pct0(drawdownLine)} 回撤线以内，组合层不另设`
              : '：压力测试载入中'}
          。
        </li>
      </ul>
      {sized.scale < 1 && sized.portfolioCap != null && (
        <p className="ip-stress-line is-breached" data-testid="ip-sizing-scale">
          {lines.length} 只的档位目标与主题上限合计 {pct(sized.capSum)}，超过组合上限 {pct0(sized.portfolioCap)}，所以每只的硬上限都按同一比例缩到原来的 {sized.scale.toFixed(2)} 倍；建议上限加起来不会超过 {pct0(sized.portfolioCap)}。
        </p>
      )}
      {research === null && <p className="ip-muted" role="status">公司研究数据没有载入，赔率可以手填。</p>}
      <div className="ip-table-wrap">
        <table className="ip-table ip-sizing-table" data-testid="ip-sizing-table">
          <caption className="ip-sr-only">半凯利与硬上限：每只持仓的参考上限</caption>
          <thead>
            <tr>
              <th scope="col">持仓</th>
              <th scope="col">当前占比</th>
              <th scope="col">赔率 b</th>
              <th scope="col">
                胜率 p<small>你的主观判断，不是统计结果</small>
              </th>
              <th scope="col">全凯利</th>
              <th scope="col">半凯利</th>
              <th scope="col">硬上限</th>
              <th scope="col">建议上限</th>
              <th scope="col">状态</th>
            </tr>
          </thead>
          <tbody>
            {sized.rows.map((r, i) => {
              const l = lines[i]
              const o = odds[l.code]
              const sc = research?.[l.code]?.scenario
              const be = r.b != null ? breakEvenWinRate(r.b) : null
              return (
                <tr key={l.code} className={r.status === 'over' ? 'is-over' : undefined}>
                  <th scope="row">
                    {sc ? <Link to={companyPath({ c: l.code, m: sc.market })}>{l.code}</Link> : l.code}{' '}
                    <span className="ip-holding-name">{l.name}</span>
                    <small>{l.theme}</small>
                  </th>
                  <td>{pct(r.weight)}</td>
                  <td>
                    {o.ok ? (
                      <>
                        {num2(o.b)}
                        <small>
                          现价 {price(sc?.price ?? null)}，悲观 {price(sc?.bear ?? null)}，基准 {price(sc?.base ?? null)}
                        </small>
                      </>
                    ) : (
                      <>
                        <span>没有可用情景</span>
                        <small>{o.reason}</small>
                        <input
                          className="ip-sizing-input"
                          type="number"
                          inputMode="decimal"
                          min="0"
                          step="0.1"
                          placeholder="手填 b"
                          aria-label={`${l.code} 赔率 b（手填）`}
                          value={bDraft[l.code] ?? ''}
                          onChange={e => setB(l.code, e.target.value)}
                        />
                      </>
                    )}
                    {be != null && <small>胜率要高于 {pct0(be)} 凯利才大于 0</small>}
                  </td>
                  <td>
                    <span className="ip-sizing-p">
                      <input
                        className="ip-sizing-input"
                        type="number"
                        inputMode="numeric"
                        min="1"
                        max="99"
                        step="1"
                        aria-label={`${l.code} 胜率 p（%，主观判断）`}
                        value={Math.round(r.p * 100)}
                        onChange={e => setP(l.code, e.target.value)}
                      />
                      %
                    </span>
                  </td>
                  <td>{r.fullKelly == null ? '—' : pct(r.fullKelly)}</td>
                  <td>{r.halfKelly == null ? '—' : pct(r.halfKelly)}</td>
                  <td>
                    {pct(r.hardCap)}
                    <small>档位 {pct0(r.tierCap)}{r.themeCap < r.tierCap ? `，主题分摊 ${pct(r.themeCap)}` : ''}</small>
                  </td>
                  <td>
                    <strong>{pct(r.suggested)}</strong>
                    {r.halfKelly == null && <small>没有赔率，只按硬上限</small>}
                  </td>
                  <td className={r.status === 'over' ? 'ip-stress-breach' : undefined}>
                    {r.status === 'over' ? '高于上限' : r.status === 'within' ? '在范围内' : '—'}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <p className="ip-muted" data-testid="ip-sizing-summary">
        按当前输入，{sized.rows.length} 只里有 {overCount} 只的当前占比高于建议上限。
        {weights.asOf ? `当前占比按 ${weights.asOf} 收盘价计` : '当前占比在价格载入前按成本计'}
        {weights.costOnly.length ? `，${weights.costOnly.join('、')} 没有价格数据、按成本计` : ''}。
        胜率 50% 时，赔率低于 1 的持仓全凯利为 0；这说明研究页的悲观情景离现价比基准情景更远，不等于必须卖出。
      </p>

      <div className="ip-sizing-why">
        <h4>为什么用半凯利，为什么还要硬上限</h4>
        <ul>
          <li>
            半凯利：在 Thorp 的连续模型里，增长率约为全凯利的 3/4，增长率的标准差约为一半（方差约 1/4）；资本曾经跌掉一半的概率，全凯利是 1/2，半凯利是 1/8。
            <cite>Thorp 2006，pp.408–409、415</cite>
          </li>
          <li>
            高估优势的代价远大于低估：对超额收益的估计更可能偏高；如果真实优势只有估计的一半，按估计值下全凯利，增长率就是 0（下注 2 倍凯利时增长率降到 0）。所以凯利只当上限用。
            <cite>Thorp 2006，pp.402、409、411</cite>
          </li>
          <li>
            逐只算的凯利不考虑相关性：多资产时 F* = C⁻¹(M − R)，相关性通过协方差矩阵进入，不能每只单独算完再相加。同主题的持仓常常一起涨跌，所以另设主题上限和组合上限。
            <cite>Thorp 2006，p.418</cite>
          </li>
          <li>
            Pabrai 用凯利定上限（“let the Kelly Formula dictate the upper bounds”），实际每笔约下 10%，并承认这样 “suboptimal”，理由是概率估计容易出错。
            <cite>Pabrai《The Dhandho Investor》第 10 章，pp.83–84</cite>
          </li>
        </ul>
      </div>

      <h3 className="ip-h3">二、彼得·林奇真实的仓位配置</h3>
      <div className="ip-sizing-lynch">
        <h4>他管麦哲伦基金时（1977–1990）</h4>
        <ul>
          <li>
            持股只数：第一年 41 只（换手率 343%），头两年 50–60 只，1980 年中 130 只，1983 年秋 900 只，约 1989 年 1,400 只。
            <cite>BTS pp.90、99、117–118；OUWS 第 16 章</cite>
          </li>
          <li>
            持股虽多，钱很集中：一半资产在前 100 只，三分之二在前 200 只；另有 500 只观察仓合计只占 1%。
            <cite>OUWS 第 16 章</cite>
          </li>
          <li>
            单只上限：基金规定买入时单只不超过 5%（涨价导致超限可以保留，但不准再加）；对一家公司最多持有其 10% 股份。书中提到的最大单只约 3%–5%（Chrysler 5%、IBM 3%）。
            <cite>BTS pp.116、118–119</cite>
          </li>
          <li>
            小仓起步：先持有少量股份，以便收到公司资料、持续跟踪，故事变好再升为主仓。
            <cite>BTS p.118；OUWS 第 16 章</cite>
          </li>
          <li>
            现金：平时不择时，只留够应付赎回的现金。
            <cite>OUWS 第 16 章</cite>
          </li>
          <li>
            他自己基金的类别分布：成长股从不超过 30–40%，稳健股和周期股通常各 10%–20%，其余是困境反转股。
            <cite>OUWS 第 16 章</cite>
          </li>
        </ul>
        <h4>他给个人投资者的建议</h4>
        <ul>
          <li>
            小组合持有 3–10 只就可以，前提是每只都有你的优势、都研究过；不要为了分散而买不了解的公司。
            <cite>OUWS 第 16 章</cite>
          </li>
          <li>
            业余投资者大约能跟踪 8–12 家公司，同一时间持有不必超过 5 家；持股太多会失去集中的优势。
            <cite>BTS p.306</cite>
          </li>
          <li>
            组合里总留一些稳健股，衰退和艰难时期有较好的保护；稳健股涨了约 40%、又没有新利好，就换成没涨的同类。
            <cite>OUWS 第 7、16 章</cite>
          </li>
          <li>
            <strong>他没有给个人开过百分比配方</strong>（“There's no pat way to quantify these risks and rewards”）。上面 30–40% 那组数字说的是他自己的基金。
            <cite>OUWS 第 16 章</cite>
          </li>
        </ul>
      </div>

      <div className="ip-table-wrap">
        <table className="ip-table ip-sizing-class" data-testid="ip-sizing-class">
          <caption>作者持仓按林奇六类（本站林奇分类数据）</caption>
          <thead>
            <tr>
              <th scope="col">类别</th>
              <th scope="col">持仓</th>
              <th scope="col">当前占比</th>
              <th scope="col">
                林奇基金的分布<small>他自己基金的分布，不是给个人的建议</small>
              </th>
            </tr>
          </thead>
          <tbody>
            {classWeights.map(c => (
              <tr key={c.cls}>
                <th scope="row">{c.cls}</th>
                <td>{c.codes.join('、')}</td>
                <td>{pct(c.weight)}</td>
                <td>{LYNCH_FUND_MIX[c.cls] ?? '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {research === undefined && <p className="ip-muted" role="status">正在载入林奇分类…</p>}
      {odd.length > 0 && (
        <p className="ip-muted" data-testid="ip-sizing-odd">
          分类存疑：
          {odd
            .map(l => {
              const x = research![l.code]!.lynch!
              return `${l.code} 显示为${x.t}，但利润增速 ${signedInt(x.g!)}%、收入增速 ${signedInt(x.rg!)}%${x.pe != null ? `、PE ${Math.round(x.pe)}` : ''}，分类可能被利润口径异常带偏`
            })
            .join('；')}
          。这里照数据显示，没有改动。
        </p>
      )}
      {unclassified && (
        <p className="ip-muted">
          未分类：{unclassified.codes.join('、')}——本站没有它们的林奇分类{lines.some(l => l.kind === 'crypto') ? '；比特币不是公司，六类不适用' : ''}。
        </p>
      )}

      <h4 className="ip-sizing-h4">对照作者的持仓</h4>
      <ul className="ip-sizing-compare" data-testid="ip-sizing-compare">
        <li>
          持仓 {lines.length} 只{lines.some(l => l.kind === 'crypto') ? '（含比特币）' : ''}。林奇说小组合 3–10 只就可以，业余投资者同时持有不必超过 5 家；超出多少，要看每只是否都跟踪得过来。
        </li>
        {biggest && (
          <li>
            最大单只是 {biggest.l.code}（当前约 {pct(biggest.w)}）。林奇的 5% 单只上限是给持股上千只的基金定的；他对个人的建议是集中在研究透的少数几家，不是照搬 5%。
          </li>
        )}
        <li>
          类别：快速增长型合计 {pct(fast?.weight ?? 0)}（他自己基金的成长股不超过 30–40%）；稳健型合计 {pct(stalwart?.weight ?? 0)}
          {stalwart ? '，他会留一些稳健股做缓冲' : '，他总会留一些稳健股做缓冲'}
          {unclassified ? `；未分类 ${pct(unclassified.weight)}` : ''}。这是对照，不是要求按他的比例调。
        </li>
      </ul>
      <p className="ip-muted ip-sizing-sources">
        来源：OUWS = Lynch《One Up on Wall Street》（按章）；BTS = Lynch《Beating the Street》（1994 Fireside 平装本页码）；Thorp 2006 =《The Kelly Criterion in Blackjack, Sports Betting, and the Stock Market》，
        Handbook of Asset and Liability Management 第 1 卷第 9 章；Pabrai《The Dhandho Investor》（2007）。
      </p>
    </section>
  )
}

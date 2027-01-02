import React, { useEffect, useState } from 'react'
import { Details } from '../components/ui/Details'
import { Link } from 'react-router-dom'
import PlainFold from '../components/PlainFold'
import { LeadText, Page, TableWrap } from '../components/ui'
import '../styles/combined-strategy.css'
import '../styles/strategy-spec.css'
import '../styles/strategy-lab.css'
import '../styles/strategy-lab-tabs.css'
import '../styles/factor-lab.css'
import { loadDataJson } from '../utils/dataJson'
import { datasetFreshness, parseDatasetMeta } from '../utils/datasetEnvelope'


export const FACTOR_LAB_LEAD =
  '「因子」就是一条选股规则，比如「专挑便宜的」「专挑业绩超预期的」。这里把论文里的和我们自己想到的规则，拿 A 股、港股、美股的历史数据一条条检验，看哪些能长期跑赢各自的比较基准。只显示进度和结论，不是买卖建议；通过检验的规则也不会自动加入综合策略。'

interface DataRow { market: string; label: string; desc: string; rows: number | null; securities: number | null; coverage: [string, string] | null; grade: string; gradeText: string; downloadedAt: string; retained?: boolean }
interface Validation { market: string; check: string; value: number | null; unit: string; note: string }
interface LedgerRow { records: number; trials: number; distinct: number; byMode: Record<string, number>; factors: string[]; last: string | null }
interface GuardMarket { start: string; end: string; used: number; batches: number }
interface Round { id: string; file: string; status: string; title?: string; plain?: string; summary?: string; candidates?: Record<string, string[]> }
interface MultipleMarket {
  market: string
  label: string
  trials: number
  effectiveTrials: number | null
  commonPeriods?: number
  tGe2Tested?: number
  missingTrials?: number
  pbo: number | null
  tGe2Actual: number | null
  tGe2Expected: number | null
  tGe2Ci90: [number | null, number | null] | null
}
interface MultipleCandidate { id: string; label: string; factor: string; dsr: number | null; nwT: number | null; srPeriod: number | null; issue?: string | null; varianceFallback?: boolean }
export interface MultipleTesting {
  scope?: string
  generatedAt?: string
  totalTrials?: number
  totalExploreDistinct?: number
  markets?: MultipleMarket[]
  candidates?: MultipleCandidate[]
  headline?: string
  caveat?: string
  unavailable?: boolean
  partial?: boolean
}
export interface Confirmation {
  market: string
  batchId: string
  factor: string
  sourceHash: string
  paramsHash: string
  configHash: string
  status: 'confirmed' | 'pending' | 'invalid'
}

export interface FactorLabData {
  generatedAt: string
  /** 数据集清单（接入统一外壳前叫 data） */
  datasets: DataRow[]
  validation: Validation[]
  ledger: Record<string, LedgerRow>
  guard: {
    budget: number
    exploreFrac: number
    embargoMonths: number
    markets: Record<string, GuardMarket>
    confirmations?: Confirmation[]
    confirmationsUnavailable?: boolean
    customBatches?: { market: string; batchId: string }[]
  }
  rounds: Round[]
  multipleTesting?: MultipleTesting
}

const RESEARCH_SOURCE = 'https://github.com/TurboSnails/BusinessWeb/blob/main/'
const CONFIRM_SOURCE = 'docs/research/factorlab-confirm-2026Q4/'
const MARKET_LABEL: Record<string, string> = { cn: 'A 股', hk: '港股', us: '美股', us_kf: '美股' }
const FACTOR_LABEL: Record<string, string> = { cn_sue: '盈余惊喜', cn_sur: '营收惊喜', turnover_vol_20d: '换手稳定', cn_multi4: 'A 股四合一组合', hk_vqs52: '港股四合一组合' }
/** 候选的白话解释：它挑什么样的股票 */
const FACTOR_PLAIN: Record<string, string> = {
  cn_sue: '挑最近一季利润明显高于过去同期正常水平的公司（业绩超预期）。',
  cn_sur: '同样的思路，看营业收入：挑收入明显超预期的公司。',
  turnover_vol_20d: '挑过去 20 个交易日换手率起伏小、交易不躁动的股票。',
  cn_multi4: '把盈余惊喜、营收惊喜、换手稳定、便宜（盈利收益率高）四项等权打分，挑总分高的。',
  hk_vqs52: '便宜 + 赚钱能力强（ROE 高）+ 半年报业绩超预期 + 股价接近 52 周高点，四项等权打分。',
}
type Outcome = 'pass' | 'weak' | 'fail'
const OUTCOME_LABEL: Record<Outcome, string> = { pass: '通过', weak: '方向对，证据不够', fail: '没通过' }
const OUTCOME_PILL: Record<Outcome, string> = { pass: 'pass', weak: 'partial', fail: 'fail' }
type FrozenIdentity = Omit<Confirmation, 'status'>
type OriginalOutcome = FrozenIdentity & { date: string; result: Outcome; text: string; dataRestricted?: boolean }

const outcomeKey = ({ market, batchId, factor, sourceHash, paramsHash, configHash }: FrozenIdentity): string =>
  JSON.stringify([market, batchId, factor, sourceHash, paramsHash, configHash])

/** 已发布的原判，仅用于对应批次中完全相同且核验成功的冻结身份。 */
const OUTCOMES: OriginalOutcome[] = [
  { market: 'cn', batchId: '2026Q4-cn', factor: 'cn_sue', sourceHash: '5e60044b630a', paramsHash: '2f0d6888b739', configHash: 'efc06e526d76', date: '2026-12-24', result: 'weak', text: '没看过的三年里，每月比同类股票多赚 0.45%，但忽高忽低，不能排除是运气。2027 年底再判一次。' },
  { market: 'cn', batchId: '2026Q4-cn', factor: 'cn_sur', sourceHash: 'e4013d23f458', paramsHash: '8f32cce74a31', configHash: 'efc06e526d76', date: '2026-12-24', result: 'weak', text: '没看过的三年里，每月多赚 0.50%，2024 年反而比同类差，不能排除是运气。2027 年底再判一次。' },
  { market: 'cn', batchId: '2026Q4-cn', factor: 'turnover_vol_20d', sourceHash: '864ea3375908', paramsHash: 'ba71e90221ca', configHash: '97643c4fdcb6', date: '2026-12-24', result: 'fail', text: '没看过的三年里，每月只多赚 0.10%，没到及格线，撤下。' },
  { market: 'cn', batchId: '2026Q4-cn', factor: 'cn_multi4', sourceHash: '005c85c7cbcc', paramsHash: '8181f7de3f67', configHash: 'efc06e526d76', date: '2026-12-24', result: 'weak', text: '没看过的三年里，每月多赚 0.61%，是四条里最好的，但还不能排除是运气，而且要一次买几百只。2027 年底再判一次。' },
  { market: 'hk', batchId: '2026Q4-hk', factor: 'hk_vqs52', sourceHash: '7663e476652b', paramsHash: '7a42a11f2fa5', configHash: '14a984b84f02', date: '2026-12-06', result: 'pass', dataRestricted: true, text: '没看过的三年里，每月多赚 0.64%。但港股数据里没有退市的公司，数字偏好看，所以只记账、不用。' },
]
const CONFIRMED_OUTCOMES = new Map(OUTCOMES.map(outcome => [outcomeKey(outcome), outcome]))

function confirmationRecords(confirmations: Confirmation[] | undefined) {
  const rows = new Map<string, Confirmation>()
  for (const row of confirmations ?? []) {
    // 同批同市场的同名因子只允许一种冻结写法。冲突时不能从中挑一条挂上历史原判。
    const key = JSON.stringify([row.market, row.batchId, row.factor])
    rows.set(key, rows.has(key) ? { ...row, status: 'invalid' } : row)
  }
  return [...rows.values()].map(row => ({
    row,
    outcome: row.status === 'confirmed' ? CONFIRMED_OUTCOMES.get(outcomeKey(row)) : undefined,
  }))
}
const MODE_LABEL: Record<string, string> = { explore: '探索', validate: '截面验证', confirm: '锁箱确认', forward: '前推' }
/** R3 → 第 3 轮 */
const roundNo = (id: string): string => { const m = /^R(\d+)$/.exec(id); return m ? `第 ${m[1]} 轮` : id }
const fmtInt = (v: number | null | undefined): string => (v == null ? '—' : v.toLocaleString('zh-CN'))
const fmtNum = (v: number | null | undefined, d = 2): string => (v == null || Number.isNaN(v) ? '—' : v.toFixed(d))

function hasMultipleTesting(mt: MultipleTesting | undefined): mt is MultipleTesting & { markets: MultipleMarket[] } {
  return !!mt && !mt.unavailable && Array.isArray(mt.markets) && mt.markets.length > 0
}

const roundMarkets = (r: Round): string[] => [...new Set(Object.keys(r.candidates ?? {}).map(m => MARKET_LABEL[m] ?? m))]
const roundHits = (r: Round): string[] => Object.values(r.candidates ?? {}).flat().map(f => FACTOR_LABEL[f] ?? f)

type Load = { state: 'loading' } | { state: 'error' } | { state: 'ok'; data: FactorLabData }

function useFactorLab(): Load {
  const [load, setLoad] = useState<Load>({ state: 'loading' })
  useEffect(() => {
    const controller = new AbortController()
    loadDataJson<FactorLabData>('factorlab.json', { signal: controller.signal })
      .then(body => setLoad(
        Array.isArray(body?.datasets) && Array.isArray(body.rounds) && body.guard?.markets
          && body.ledger && Array.isArray(body.validation) && typeof body.generatedAt === 'string'
          ? { state: 'ok', data: body }
          : { state: 'error' },
      ))
      .catch(() => { if (!controller.signal.aborted) setLoad({ state: 'error' }) })
    return () => controller.abort()
  }, [])
  return load
}

function Steps(): JSX.Element {
  const steps = [
    ['探索初筛', '只用探索区的股票和历史数据，每次评估自动记账。'],
    ['换一批股票再看', '在同一时期换一批没用于探索的股票，每条规则按固定口径验证。'],
    ['先写下门槛', '把候选和「怎样才算通过」写下来提交，之后不能改。'],
    ['开锁箱', '按各市场规定的封存区间与冻结批次确认，每个候选只确认一次。'],
    ['前推跟踪', '按预注册口径记录随后公布的新数据，再按指定条件复核。'],
  ]
  return (
    <ol className="fl-steps" data-testid="fl-steps">
      {steps.map(([t, d], i) => (
        <li key={t} className="fl-step">
          <span className="fl-step__no" aria-hidden="true">{i + 1}</span>
          <span className="fl-step__body"><strong>{t}</strong><span>{d}</span></span>
        </li>
      ))}
    </ol>
  )
}

function Glossary(): JSX.Element {
  const terms: Array<[string, string]> = [
    ['跑赢 / 超额', '和同一批股票的平均表现相比多赚的部分；这里只看「只买入」能拿到的，不算做空。'],
    ['t 值', '衡量估计值离零有多少个标准误。若真实效应为零，且单个检验的统计量近似服从标准正态，得到 t ≥ 2 的单侧概率约为 2.3%。'],
    ['锁箱', '预先封存的一段数据，按批次核对。每个冻结候选只确认一次。'],
    ['幸存者偏差', '数据里只剩下今天还在上市的公司，退市的输家被漏掉，结果会显得偏好。'],
    ['过拟合', '规则是照着历史「量身定做」出来的，换一段时间就失灵。'],
  ]
  return (
    <dl className="fl-glossary" data-testid="fl-glossary">
      {terms.map(([t, d]) => (
        <div key={t} className="fl-glossary__item"><dt>{t}</dt><dd>{d}</dd></div>
      ))}
    </dl>
  )
}

function BottomLine({ data }: { data: FactorLabData }): JSX.Element {
  const trials = Object.values(data.ledger).reduce((n, l) => n + (l?.trials ?? 0), 0)
  const rows = confirmationRecords(data.guard.confirmationsUnavailable ? undefined : data.guard.confirmations)
  const judged = rows.flatMap(({ outcome }) => outcome ? [outcome] : [])
  const count = (result: Outcome): number => judged.filter(outcome => outcome.result === result).length
  const completedRounds = data.rounds.filter(round => round.status === '已完成').length
  return (
    <section className="fl-bottom sky-block" aria-labelledby="fl-bottom-title" data-testid="fl-bottom-line">
      <h2 id="fl-bottom-title" className="fl-bottom__title">研究进度</h2>
      <ul className="fl-stats">
        <li className="fl-stat"><span className="fl-stat__value">{completedRounds} / {data.rounds.length}</span><span className="fl-stat__label">轮研究已完成</span></li>
        <li className="fl-stat"><span className="fl-stat__value">{fmtInt(trials)}</span><span className="fl-stat__label">次成功评估</span></li>
        {judged.length > 0 && (
          <li className="fl-stat"><span className="fl-stat__value">{judged.length}</span><span className="fl-stat__label">条已核对原判：{count('pass')} 条通过、{count('weak')} 条证据不够、{count('fail')} 条没通过</span></li>
        )}
      </ul>
      {data.guard.confirmations === undefined && !data.guard.confirmationsUnavailable && <p className="fl-bottom__note">这份快照未附锁箱冻结身份和确认记录，可查阅历史轮次与判定原件。</p>}
    </section>
  )
}

function Candidates({ guard }: { guard: FactorLabData['guard'] }): JSX.Element {
  const rows = confirmationRecords(guard.confirmationsUnavailable ? undefined : guard.confirmations)
  const researchSource = (market: string): string => RESEARCH_SOURCE + CONFIRM_SOURCE + (market === 'cn' ? 'RESULTS-cn.md' : 'confirm-hk_vqs52.json')
  return (
    <section className="ss-section" aria-labelledby="fl-cands-title">
      <h2 id="fl-cands-title">锁箱确认</h2>
      {guard.confirmationsUnavailable ? <p className="ss-p">这份快照缺少核对确认所需的登记记录，判定暂不显示。</p> : rows.length > 0 ? (
        <ul className="fl-cards" data-testid="fl-candidates">
          {rows.map(({ row, outcome }) => (
            <li key={outcomeKey(row)} className="fl-card">
              <div className="fl-card__meta">
                <span className="lab-pill" data-status="partial">{MARKET_LABEL[row.market] ?? row.market}</span>
                <span title={`参数 ${row.paramsHash} · 配置 ${row.configHash}`}>批次 {row.batchId} · 源码 {row.sourceHash}</span>
              </div>
              <h3 className="fl-card__title">{FACTOR_LABEL[row.factor] ?? row.factor}</h3>
              {outcome && FACTOR_PLAIN[row.factor] ? <p className="fl-card__desc">{FACTOR_PLAIN[row.factor]}</p> : null}
              {outcome ? (
                <p className="fl-card__next">
                  <span className="lab-pill" data-status={OUTCOME_PILL[outcome.result]}>{OUTCOME_LABEL[outcome.result]}{outcome.dataRestricted && '（数据受限）'}</span>
                  {' '}{outcome.text}（{outcome.date} 确认，<a href={researchSource(row.market)}>判定原件</a>）
                </p>
              ) : (
                <p className="fl-card__next">{{
                  confirmed: '确认记录已核对，暂无匹配的公开判定',
                  pending: '已冻结，等待确认',
                  invalid: '确认记录待核对',
                }[row.status] ?? '确认记录待核对'}</p>
              )}
            </li>
          ))}
        </ul>
      ) : <p className="ss-p">本快照{guard.confirmations ? '未列出冻结候选' : '只收录历史轮次'}。</p>}
      <p className="ss-p lab-rule">
        2026 年第四季度历史原件：<a href={researchSource('cn')}>A 股判定</a>、<a href={researchSource('hk')}>港股确认</a>。
        判定使用当时登记的同池基准，月度超额未扣买卖成本。
      </p>
    </section>
  )
}

function Rounds({ rounds }: { rounds: Round[] }): JSX.Element {
  return (
    <PlainFold id="fl-rounds" title="每一轮试了什么" plain="各轮的当时记录，包括筛出的历史线索和待完成计划。">
      <p className="ss-p">点开一行可以看研究口径的原始记录（含 t 值等统计数字）。</p>
      <ol className="fl-rounds" data-testid="fl-rounds">
        {rounds.map(r => {
          const hits = roundHits(r)
          return (
            <li key={r.id} className="fl-round">
              <Details foldId={`round-${r.id}`}>
                <summary className="fl-round__summary">
                  <span className="fl-round__no">{roundNo(r.id)}<span className="fl-round__id">（{r.id}）</span></span>
                  <span className="fl-round__main">
                    <span className="fl-round__title">{r.title ?? (r.summary ? r.summary.slice(0, 24) : r.id)}</span>
                    {r.plain ? <span className="fl-round__plain">{r.plain}</span> : null}
                  </span>
                  <span className="fl-round__tags">
                    {roundMarkets(r).map(m => <span key={m} className="fl-tag">{m}</span>)}
                    {r.status !== '已完成'
                      ? <span className="lab-pill">{r.status}</span>
                      : hits.length
                        ? <span className="lab-pill" data-status="partial">历史线索 {hits.length} 个</span>
                        : <span className="lab-pill">没有候选</span>}
                  </span>
                </summary>
                <div className="fl-round__detail">
                  {r.summary ? <p>当时的记录：{r.summary}</p> : <p>还没有结果。</p>}
                  {hits.length ? <p>{r.status === '已完成' ? '历史线索' : '计划尝试'}：{hits.join('、')}</p> : null}
                  {r.id === 'R9' && <p>当时的美股计划把高盈利收益率标为部分泄露，最终能否确认以冻结登记为准。</p>}
                  {/^docs\/research\/factorlab\/rounds\/[\w-]+\.md$/.test(r.file) &&
                    <p><a href={RESEARCH_SOURCE + r.file}>查看本轮原件</a></p>}
                </div>
              </Details>
            </li>
          )
        })}
      </ol>
    </PlainFold>
  )
}

function ResearcherDetails({ data }: { data: FactorLabData }): JSX.Element {
  const mt = data.multipleTesting
  const historical = mt?.scope !== 'explore-monthly-v1'
  const meta = parseDatasetMeta(data)
  return (
    <details className="lab-fails fl-more" data-testid="fl-more">
      <summary className="lab-fails__summary">
        给研究者看的细节
        <span className="lab-fails__hint">试验记账、运气校正、数据来源、引擎校验</span>
      </summary>
      <div className="lab-fails__body">
        <section className="ss-section" aria-labelledby="fl-guard-title">
          <h3 id="fl-guard-title">试验次数与锁箱</h3>
          <p className="ss-p">试验做得越多，越容易挑到碰巧好看的结果。探索区的分析估计有效试验数，锁箱确认另按各批预注册的统计口径做 Holm 校正。</p>
          <TableWrap label="各市场的试验次数与锁箱预算" className="lab-wrap">
            <table className="cs-table lab-table" data-testid="fl-guard">
              <thead>
                <tr>
                  <th scope="col" className="lab-sticky">市场</th>
                  <th scope="col" className="num">已做试验</th>
                  <th scope="col">按阶段</th>
                  <th scope="col">锁箱区间</th>
                  <th scope="col" className="num">已用确认名额</th>
                </tr>
              </thead>
              <tbody>
                {Object.entries(data.guard.markets).map(([m, g]) => {
                  const l = data.ledger[m]
                  return (
                    <tr key={m}>
                      <th scope="row" className="lab-sticky">{m === 'us_kf' ? '美国因子组合' : MARKET_LABEL[m] ?? m}</th>
                      <td className="num">{fmtInt(l?.trials ?? 0)}</td>
                      <td>{l && Object.keys(l.byMode).length ? Object.entries(l.byMode).map(([k, v]) => `${MODE_LABEL[k] ?? k} ${v}`).join('，') : '—'}</td>
                      <td>{g.start} 至 {g.end}</td>
                      <td className="num">{g.used} / {data.guard.budget}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </TableWrap>
          {!!data.guard.customBatches?.length && <p className="ss-p lab-rule">
            另有按专用流程登记的批次：{data.guard.customBatches.map(({ market, batchId }) => `${MARKET_LABEL[market] ?? market} ${batchId}`).join('、')}。这里仅计入预算。
          </p>}
        </section>

        {mt?.unavailable && <p className="ss-p" role="status">本次快照无法计算探索区多重检验。</p>}
        {hasMultipleTesting(mt) ? (
          <section className="ss-section" aria-labelledby="fl-luck-title" data-testid="fl-luck">
            <h3 id="fl-luck-title">试了这么多次，会不会是运气</h3>
            {historical ? (
              <p className="ss-p">历史统计快照（旧口径）。<a href={RESEARCH_SOURCE + 'docs/research/factorlab/MULTIPLE-TESTING.md'}>查看原报告</a>。</p>
            ) : <p className="ss-p">{mt.headline}</p>}
            {mt.partial && <p className="ss-p">部分试验序列或候选数据缺失，统计范围见下表。</p>}
            <p className="ss-p">
              探索区一共试过 {fmtInt(mt.totalExploreDistinct)} 种写法（登记 {fmtInt(mt.totalTrials)} 次）。
              写法彼此相关，按月度收益抱团后「有效试验数」更少；过拟合概率衡量「样本里看起来最好的，换一段样本是否还好」——接近 0.5 表示挑选几乎没信息，明显低于 0.5 才像有货。
              若真实效应为零且单个检验近似服从标准正态，得到 t ≥ 2 的单侧概率约为 2.3%。
              紧缩夏普则是：单个写法的夏普，扣掉「试这么多次后纯运气也能摸到的最好水平」，常用门槛 0.95。
            </p>
            <TableWrap label="各市场多重检验摘要" className="lab-wrap">
              <table className="cs-table lab-table" data-testid="fl-luck-markets">
                <thead>
                  <tr>
                    <th scope="col" className="lab-sticky">市场</th>
                    <th scope="col" className="num">探索写法</th>
                    <th scope="col" className="num">有效试验数</th>
                    <th scope="col" className="num">过拟合概率</th>
                    <th scope="col" className="num">t 值 ≥ 2 的写法</th>
                    <th scope="col" className="num">运气预期</th>
                    {!historical && <th scope="col">可比覆盖</th>}
                  </tr>
                </thead>
                <tbody>
                  {mt.markets.map(m => (
                    <tr key={m.market}>
                      <th scope="row" className="lab-sticky">{m.label}</th>
                      <td className="num">{fmtInt(m.trials)}</td>
                      <td className="num">{fmtInt(m.effectiveTrials)}</td>
                      <td className="num">{fmtNum(m.pbo, 2)}</td>
                      <td className="num">{fmtInt(m.tGe2Actual)}</td>
                      <td className="num">
                        {fmtNum(m.tGe2Expected, 1)}
                        {m.tGe2Ci90 && m.tGe2Ci90.every(value => value != null)
                          ? `（${fmtNum(m.tGe2Ci90[0], 0)}–${fmtNum(m.tGe2Ci90[1], 0)}）` : ''}
                      </td>
                      {!historical && <td>{fmtInt(m.commonPeriods)} 个共同月份 · {fmtInt(m.tGe2Tested)} 个已计算 · {fmtInt(m.missingTrials)} 个缺序列</td>}
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableWrap>
            {mt.candidates && mt.candidates.length > 0 ? (
              <>
                <p className="ss-p">下表用 A 股候选在探索区的收益序列计算紧缩夏普。锁箱判定按各批预注册口径另行报告。</p>
                <TableWrap label="候选的探索区紧缩夏普" className="lab-wrap">
                  <table className="cs-table lab-table" data-testid="fl-luck-candidates">
                    <thead>
                      <tr>
                        <th scope="col" className="lab-sticky">候选</th>
                        <th scope="col" className="num">t 值</th>
                        <th scope="col" className="num">紧缩夏普</th>
                      </tr>
                    </thead>
                    <tbody>
                      {mt.candidates.map(c => (
                        <tr key={c.id}>
                          <th scope="row" className="lab-sticky">{FACTOR_LABEL[c.factor] ?? c.label}</th>
                          <td className="num">{fmtNum(c.nwT, 2)}</td>
                          <td className="num">
                            {fmtNum(c.dsr, 2)}
                            {c.issue && <span className="lab-rule">数据不足</span>}
                            {c.varianceFallback && <span className="lab-rule">方差使用理论近似</span>}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </TableWrap>
              </>
            ) : null}
            {mt.caveat ? <p className="ss-p lab-rule">{mt.caveat}</p> : null}
          </section>
        ) : null}

        <section className="ss-section" aria-labelledby="fl-data-title">
          <h3 id="fl-data-title">数据</h3>
          <TableWrap label="各市场数据概况" className="lab-wrap">
            <table className="cs-table lab-table" data-testid="fl-data">
              <thead>
                <tr>
                  <th scope="col" className="lab-sticky">数据集</th>
                  <th scope="col" className="num">证券 / 公司</th>
                  <th scope="col" className="num">行数</th>
                  <th scope="col">区间</th>
                  <th scope="col">幸存者偏差</th>
                  <th scope="col">清单取数日</th>
                </tr>
              </thead>
              <tbody>
                {data.datasets.map(d => {
                  const freshness = meta.success ? datasetFreshness({
                    asOf: d.downloadedAt || null,
                    calendar: meta.data.calendar,
                    frequency: meta.data.frequency,
                    expectedLagDays: meta.data.expectedLagDays,
                  }) : null
                  return (
                    <tr key={d.market}>
                      <th scope="row" className="lab-sticky">{d.label}<span className="lab-rule">{d.desc}</span></th>
                      <td className="num">{fmtInt(d.securities)}</td>
                      <td className="num">{fmtInt(d.rows)}</td>
                      <td>{d.coverage ? `${d.coverage[0].slice(0, 7)} 至 ${d.coverage[1].slice(0, 7)}` : '—'}</td>
                      <td>{d.gradeText}</td>
                      <td>
                        {d.downloadedAt || '—'}
                        {d.retained && <span className="lab-rule">沿用上次清单</span>}
                        {freshness?.stale && <span className="lab-rule">{freshness.detail}</span>}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </TableWrap>
          <p className="ss-p">有幸存者偏差的数据（港股、美股个股）上得到的结论，不能单独据此采用。</p>
        </section>

        <section className="ss-section" aria-labelledby="fl-val-title">
          <h3 id="fl-val-title">引擎校验</h3>
          <ul className="ss-list" data-testid="fl-validation">
            {data.validation.map(v => (
              <li key={v.check}><strong>{v.check}</strong>{v.value != null ? `：${v.unit} ${v.value.toFixed(2)}` : ''}。{v.note}。</li>
            ))}
          </ul>
        </section>

        <section className="ss-section" aria-labelledby="fl-run-title">
          <h3 id="fl-run-title">在本机运行</h3>
          <p className="ss-p">代码在仓库 <code>research-py/factorlab/</code>，数据只存本机（不进 git）。常用命令：</p>
          <pre className="ss-p"><code>{`cd research-py
uv run python -m factorlab.cli list-factors
uv run python -m factorlab.cli eval --market cn --factor rev_1m
uv run python -m factorlab.cli ledger --market cn
uv run python -m factorlab.export_site   # 更新本页数据`}</code></pre>
          <p className="ss-p">设计、数据说明和校验记录见仓库 <code>docs/research/factorlab/</code>。</p>
        </section>
      </div>
    </details>
  )
}

export default function FactorLab(): JSX.Element {
  const load = useFactorLab()
  return (
    <Page className="cs-page ss-page lab-page fl-page">
      <header className="page-head cs-head">
        <h1 className="visually-hidden">因子实验室</h1>
        <LeadText className="cs-head__lead" data-testid="fl-lead">{FACTOR_LAB_LEAD}</LeadText>
      </header>

      <div className="ss-body">
        {load.state !== 'ok' ? (
          <p className={load.state === 'loading' ? 'ss-p hold-screen' : 'ss-p'} data-testid="fl-status">{load.state === 'loading' ? '读数加载中…' : '读数暂时加载不了'}</p>
        ) : (
          <>
            <BottomLine data={load.data} />
            <Candidates guard={load.data.guard} />
          </>
        )}

        <PlainFold id="fl-steps" title="一条规则要过哪几关" plain="一共五关，防止把碰巧好看的当成真本事。">
          <p className="ss-p">关卡设计的目的只有一个：防止把碰巧好看的规则当成真本事。</p>
          <Steps />
        </PlainFold>

        {load.state === 'ok' ? <Rounds rounds={load.data.rounds} /> : null}

        <PlainFold id="fl-terms" title="看懂这页的几个词" plain="因子、锁箱、候选是什么意思。">
          <Glossary />
        </PlainFold>

        {load.state === 'ok' ? (
          <>
            <ResearcherDetails data={load.data} />
            <p className="ss-p" data-testid="fl-generated">页面快照生成于 {load.data.generatedAt.slice(0, 10)}。</p>
          </>
        ) : null}
      </div>

      <footer className="cs-footer" role="note">
        <p>
          美股仓位规则见 <Link to="/invest/strategy">综合策略</Link>；没通过的低频研究见 <Link to="/invest/strategy-lab">研究中</Link>，
          通过检验的见 <Link to="/invest/verified">通过检验</Link>；因子方法与口径见 <Link to="/invest/fundamental-quant">基本面量化</Link>。
        </p>
        <p>历史统计，不构成买卖建议。</p>
      </footer>
    </Page>
  )
}

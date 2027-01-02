import React from 'react'
import { TableWrap } from '../../components/ui'
import us from './data/multi-factor-combo-us.json'
import execution from './data/multi-factor-execution-cn.json'
import cn from './data/multi-factor-combo-cn.json'

/**
 * L-146 / L-147 三维组合回测（仓位 × 股票放什么 × 不放股票的钱放哪里）。
 * 数字来自 docs/research/multi-factor-combo-2026-12-16 与 multi-factor-combo-cn-2026-12-16 的 results.json（export_ui.py 导出）。
 */

interface Stat { cagr: number; mdd: number; sharpe?: number }
interface MainRow extends Stat { key: string; label: string; kind: string }
interface Gate { id: string; label: string; pass: boolean; text: string }
interface Marginal extends Stat { dim: string; opt: string; label: string }
interface CrisisRow { name: string; from: string; to: string; [k: string]: string | number }
export interface ComboData {
  ledger: string
  asOf: string
  window: string[]
  spec: string
  benchmark: Stat & { label: string }
  current: Stat & { label: string }
  cands: (Stat & { key: string; label: string; verdict: string })[]
  beatsCurrent: boolean
  main: MainRow[]
  gates: Record<'C1' | 'C2', Gate[]>
  marginal: Marginal[]
  grid: { cells: number; passCur: number; top: Stat & { label: string; vsCur: { dCagr: number; dMdd: number } } }
  later: { label: string; rows: (Stat & { key: string; label: string })[] }
  crisis: { cols: string[]; rows: CrisisRow[] }
}

export const US_COMBO: ComboData = {
  ...us,
  benchmark: { ...us.benchmark, label: '持有 Ken French 美国大盘含息' },
}
export const CN_COMBO = cn as ComboData
const CN_EXTRA = cn

export const pct = (v: number): string => `${v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}%`
const pp = (v: number): string => `${v < 0 ? '−' : '+'}${Math.abs(v).toFixed(2)}`
const pct1 = (v: number): string => `${v < 0 ? '−' : '+'}${Math.abs(v).toFixed(1)}%`

export const rowOf = (d: ComboData, key: string): MainRow => d.main.find(r => r.key === key)!
const marg = (d: ComboData, opt: string): Marginal => d.marginal.find(m => m.opt === opt)!
/** 某一维换一个选项、其他两维取平均时，年化多出多少个百分点 */
export const gain = (d: ComboData, from: string, to: string): number => marg(d, to).cagr - marg(d, from).cagr

const COL_LABEL: Record<string, string> = {
  H: '一直持有', R2: '现行 R2', R4: '现行 ④', C1: 'C1', C2: 'C2', B: 'v2.2 单独', LVHOLD: '持有红利低波',
}

function MainTable({ d, id, benchName }: { d: ComboData; id: string; benchName: string }): JSX.Element {
  const h = rowOf(d, 'H')
  return (
    <TableWrap label="候选、现行与对照">
      <table className="cs-table" data-testid={`${id}-main`}>
        <thead>
          <tr>
            <th scope="col">写法</th>
            <th scope="col">类型</th>
            <th scope="col" className="num">年化</th>
            <th scope="col" className="num">最大回撤</th>
            <th scope="col" className="num">夏普</th>
            <th scope="col" className="num">对{benchName} Δ年化 / Δ回撤</th>
          </tr>
        </thead>
        <tbody>
          {d.main.map(r => (
            <tr key={r.key}>
              <th scope="row">{r.key === 'H' ? d.benchmark.label : r.label}</th>
              <td>{r.kind === '确认候选' ? '主候选' : r.kind}</td>
              <td className="num">{pct(r.cagr)}</td>
              <td className="num">{pct(r.mdd)}</td>
              <td className="num">{r.sharpe?.toFixed(2) ?? '—'}</td>
              <td className="num">{r.key === 'H' ? '—' : `${pp(r.cagr - h.cagr)} / ${pp(Math.abs(r.mdd) - Math.abs(h.mdd))}`}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </TableWrap>
  )
}

function GateTable({ d, id }: { d: ComboData; id: string }): JSX.Element {
  return (
    <TableWrap label="逐条门槛">
      <table className="cs-table" data-testid={`${id}-gates`}>
        <thead>
          <tr>
            <th scope="col">门槛</th>
            <th scope="col">C1</th>
            <th scope="col">C2</th>
          </tr>
        </thead>
        <tbody>
          {d.gates.C1.map((a, i) => {
            const b = d.gates.C2[i]
            return (
              <tr key={a.id}>
                <th scope="row">
                  {a.id} {a.id === 'O1' ? '对持有基准的年化增幅须大于回撤加深幅度' : a.id === 'O3' ? '对现行对照也须过线' : a.label}
                </th>
                <td>{a.pass ? '过' : '不过'}：{a.text}</td>
                <td>{b.pass ? '过' : '不过'}：{b.text}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </TableWrap>
  )
}

function MarginalTable({ d, id }: { d: ComboData; id: string }): JSX.Element {
  return (
    <TableWrap label="三个维度各自的平均">
      <table className="cs-table" data-testid={`${id}-marginal`}>
        <thead>
          <tr>
            <th scope="col">维度</th>
            <th scope="col">选项</th>
            <th scope="col" className="num">平均年化</th>
            <th scope="col" className="num">平均最大回撤</th>
          </tr>
        </thead>
        <tbody>
          {d.marginal.map((m, i) => (
            <tr key={m.dim + m.opt}>
              <th scope="row">{i === 0 || d.marginal[i - 1].dim !== m.dim ? m.dim : ''}</th>
              <td>{m.label}</td>
              <td className="num">{pct(m.cagr)}</td>
              <td className="num">{pct(m.mdd)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </TableWrap>
  )
}

function LaterTable({ d, id }: { d: ComboData; id: string }): JSX.Element {
  return (
    <TableWrap label={d.later.label}>
      <table className="cs-table" data-testid={`${id}-later`}>
        <thead>
          <tr>
            <th scope="col">{d.later.label}</th>
            <th scope="col" className="num">年化</th>
            <th scope="col" className="num">最大回撤</th>
          </tr>
        </thead>
        <tbody>
          {d.later.rows.map(r => (
            <tr key={r.key}>
              <th scope="row">{r.key === 'H' ? d.benchmark.label : r.label}</th>
              <td className="num">{pct(r.cagr)}</td>
              <td className="num">{pct(r.mdd)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </TableWrap>
  )
}

function CrisisTable({ d, id }: { d: ComboData; id: string }): JSX.Element {
  return (
    <TableWrap label="危机段累计收益">
      <table className="cs-table" data-testid={`${id}-crisis`}>
        <thead>
          <tr>
            <th scope="col">危机段</th>
            {d.crisis.cols.map(c => <th key={c} scope="col" className="num">{COL_LABEL[c] ?? c}</th>)}
          </tr>
        </thead>
        <tbody>
          {d.crisis.rows.map(r => (
            <tr key={r.name}>
              <th scope="row">{r.name}<span className="lab-th-sub">{r.from} 至 {r.to}</span></th>
              {d.crisis.cols.map(c => <td key={c} className="num">{pct1(r[c] as number)}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </TableWrap>
  )
}

function Status({ d }: { d: ComboData }): JSX.Element {
  return (
    <p className="lab-status">
      {d.asOf} · {d.ledger} · C1 {d.cands[0].verdict}、C2 {d.cands[1].verdict} · 超预算 · 用户要求 · 未做独立复算
    </p>
  )
}

export function MultiFactorComboUsStudy(): JSX.Element {
  const d = US_COMBO
  const id = 'lab-multi-factor-combo-us'
  const [c1, c2, cur, h, k2] = ['C1', 'C2', 'R2', 'H', 'K2'].map(k => rowOf(d, k))
  const o3 = (c: 'C1' | 'C2') => d.gates[c].find(g => g.id === 'O3')!
  return (
    <article className="ss-section lab-study" id={id} aria-labelledby={`${id}-title`} data-testid={id}>
      <Status d={d} />
      <h3 id={`${id}-title`}>美股三维组合：仓位、股票放什么、闲钱放哪里，合起来能不能比现在更好？</h3>

      <div className="ss-cover lab-answer" data-testid={`${id}-answer`}>
        <p className="ss-cover__summary">
          <strong>C1、C2 对持有基准均过线，对现行 R2 均未过线。</strong>
          C1 年化 {pct(c1.cagr)}、回撤 {pct(c1.mdd)}，C2 {pct(c2.cagr)} / {pct(c2.mdd)}。现行 R2（v2.2 + 谷底回补 + 管理期货）为 {pct(cur.cagr)} / {pct(cur.mdd)}，持有基准（Ken French 美国大盘含息，不计费用）为 {pct(h.cagr)} / {pct(h.mdd)}。
          C1 对 R2 {o3('C1').text}，成本翻倍仍未过线。C2 的趋势票与 v2.2 已有的均线降档重复，回撤更深。
        </p>
      </div>

      <p className="ss-p">
        <strong>怎么测的</strong>：三个维度各挑已有研究里站得住的写法拼起来——① 现在放多少股票（v2.2 宏观档位、谷底回补、十个月均线趋势票）；
        ② 股票放什么（宽基、12 行业里最强的板块、板块动量与低波行业各半）；③ 不放股票的钱放哪里（现金，或最多 15% 管理期货）。
        {d.window[0]} 至 {d.window[1]}，按月计算。方案记载候选和门槛在计算前写定（摘要 {d.spec}），方案与结果首次见于同一 Git 提交。
        12 月美股确认名额已用完，本次按探索处理。共用模块核对了旧结果，组合未做独立复算。
      </p>

      <h4 className="ss-h3">主要数字（{d.window[0]} 至 {d.window[1]}）</h4>
      <MainTable d={d} id={id} benchName="持有基准" />

      <h4 className="ss-h3">逐条门槛</h4>
      <GateTable d={d} id={id} />

      <h4 className="ss-h3">三个维度各自贡献多少（{d.grid.cells} 种组合，其他两维取平均）</h4>
      <MarginalTable d={d} id={id} />
      <ul className="ss-p" data-testid={`${id}-notes`}>
        <li><strong>谷底回补</strong>：多 {pp(gain(d, 'V', 'VR'))} 个百分点，回撤几乎不变——仓位这一维里最划算的一步。</li>
        <li><strong>管理期货</strong>：多 {pp(gain(d, 'CASH', 'MF'))}，回撤不变；它和股票超额的相关只有 {us.corrMfMkt.toFixed(2)}，分散效果稳定。</li>
        <li><strong>板块动量</strong>：多 {pp(gain(d, 'MKT', 'SEC'))}，但用的是 12 个行业的学术数据；换成 9 只能买的板块 ETF（L-077），2000 年以后几乎没有增量。这一维的数字不能直接当真。</li>
        <li><strong>趋势票</strong>：叠在 v2.2 上只加回撤、不加收益，因为 v2.2 的档位里已经含「跌破十个月均线降一档」。</li>
      </ul>
      <p className="ss-p" data-testid={`${id}-top`}>
        {d.grid.cells} 种组合里年化最高的是「{d.grid.top.label}」：{pct(d.grid.top.cagr)} / {pct(d.grid.top.mdd)}，对 R2 Δ年化 {pp(d.grid.top.vsCur.dCagr)} / Δ回撤 {pp(d.grid.top.vsCur.dMdd)}，
        是唯一对 R2 也过线的（共 {d.grid.passCur} 种）。它是看过全部组合后挑出的，股票部分用的是 12 行业学术数据，只作描述。现有前推分别跟踪 K2（L-141，历史读数 {pct(k2.cagr)} / {pct(k2.mdd)}）和 R2（L-086），两项预计于 2029 年 12 月首次判定。
      </p>

      <h4 className="ss-h3">{d.later.label}：C1、C2 的年化均低于持有基准</h4>
      <LaterTable d={d} id={id} />

      <h4 className="ss-h3">危机段（累计收益）</h4>
      <CrisisTable d={d} id={id} />
      <p className="ss-p">完整结果、{d.grid.cells} 种组合逐格与相关矩阵见 <code>docs/research/multi-factor-combo-2026-12-16/RESULTS.md</code>。</p>
    </article>
  )
}

export function MultiFactorComboCnStudy(): JSX.Element {
  const d = CN_COMBO
  const id = 'lab-multi-factor-combo-cn'
  const [c1, c2, cur, h, lv] = ['C1', 'C2', 'R4', 'H', 'LVHOLD'].map(k => rowOf(d, k))
  const curLater = d.later.rows.find(r => r.key === 'R4')!
  const o3 = (c: 'C1' | 'C2') => d.gates[c].find(g => g.id === 'O3')!
  const top = CN_EXTRA.grid.top
  return (
    <article className="ss-section lab-study" id={id} aria-labelledby={`${id}-title`} data-testid={id}>
      <Status d={d} />
      <h3 id={`${id}-title`}>A 股三维组合：择时、红利低波、金债合起来，能不能比现在的择时更好？</h3>

      <div className="ss-cover lab-answer" data-testid={`${id}-answer`}>
        <p className="ss-cover__summary">
          <strong>C1、C2 对持有沪深 300 全收益均过线，对规则④的沪深 300 单指数代理均未过线。</strong>
          C1 年化 {pct(c1.cagr)}、回撤 {pct(c1.mdd)}，C2 {pct(c2.cagr)} / {pct(c2.mdd)}。规则④的代理为 {pct(cur.cagr)} / {pct(cur.mdd)}，不计费用的持有基准为 {pct(h.cagr)} / {pct(h.mdd)}。
          两项对代理分别 {o3('C1').text}、{o3('C2').text}，2008 年危机段都跌约一半。实际规则④使用四只宽基。
        </p>
      </div>

      <p className="ss-p">
        <strong>怎么测的</strong>：① 现在放多少股票（五月卖出半仓、择时管一半、择时全进全出）；② 股票放什么（沪深 300、红利低波、各半）；
        ③ 不放股票的钱放哪里（现金、国债、15% 黄金 + 国债）。{d.window[0]} 至 {d.window[1]}，按日计算，空仓现金按 3 个月 Shibor。
        方案记载候选和门槛在计算前写定（摘要 {d.spec}），方案与结果首次见于同一 Git 提交。12 月 A 股确认名额已用完，本次按探索处理。共用模块核对了旧结果，组合未做独立复算。
      </p>

      <h4 className="ss-h3">执行对照（{execution.window.join(' 至 ')}）</h4>
      <p className="ss-p">执行敏感性检验仍用规则④的沪深 300 单指数代理。死叉确认后推迟到下一交易日收盘卖出，每日调仓计入资产涨跌导致的权重漂移。实际 ETF 计划使用次日开盘价。</p>
      <TableWrap label="A 股执行对照">
        <table className="cs-table" data-testid="cn-execution">
          <thead><tr><th>写法</th><th>年化</th><th>最大回撤</th><th>对规则④</th></tr></thead>
          <tbody>{execution.rows.map(r => <tr key={r.key}>
            <th>{COL_LABEL[r.key]}</th><td>{pct(r.cagr)}</td><td>{pct(r.mdd)}</td>
            <td>{r.beatsCurrent == null ? '对照' : r.beatsCurrent ? '过线' : '不过线'}</td>
          </tr>)}</tbody>
        </table>
      </TableWrap>
      <h4 className="ss-h3">原方案口径（死叉当日收盘卖，仅对目标权重变化计费）</h4>
      <MainTable d={d} id={id} benchName="持有沪深 300" />

      <h4 className="ss-h3">逐条门槛</h4>
      <GateTable d={d} id={id} />

      <h4 className="ss-h3">三个维度各自贡献多少（{d.grid.cells} 种组合，其他两维取平均）</h4>
      <MarginalTable d={d} id={id} />
      <ul className="ss-p" data-testid={`${id}-notes`}>
        <li><strong>红利低波是最大的一块</strong>：比沪深 300 多 {pp(gain(d, 'MKT', 'LV'))} 个百分点、回撤还更浅。但 2014 年以前是指数发布前回填的，之后又赶上红利行情和利率下行，不是干净证据。一直持有红利低波 {pct(lv.cagr)} / {pct(lv.mdd)}，2008 年也跌了六成多。</li>
        <li><strong>仓位这一维是收益和回撤二选一</strong>：择时全进全出把回撤砍到一半以下，但年化比五月卖出半仓少 {gain(d, 'G', 'M').toFixed(2)} 个百分点。</li>
        <li><strong>闲钱放什么几乎无所谓</strong>：现金、国债、金债三种写法全期平均年化 {['CASH', 'BOND', 'GB'].map(k => pct(marg(d, k).cagr)).join(' / ')}。</li>
      </ul>

      <h4 className="ss-h3">择时信号和红利低波互相打架</h4>
      <p className="ss-p" data-testid={`${id}-clash`}>
        {d.grid.cells} 种组合里对 ④ 也过线的有 {d.grid.passCur} 种，全是「择时全进全出 × 红利低波或各半」。但 ④ 的信号是「沪深 300 跑赢红利」才算牛市，
        这时买红利低波正好买在它相对弱的时候：2014 年起这 {d.grid.passCur} 种年化只有 {pct(Math.min(...CN_EXTRA.grid.passCurRows.map(r => r.later.cagr)))}–{pct(Math.max(...CN_EXTRA.grid.passCurRows.map(r => r.later.cagr)))}，
        ④ 是 {pct(curLater.cagr)}。要用红利低波，就不要用这个信号来管它。
      </p>
      <p className="ss-p" data-testid={`${id}-top`}>
        年化最高的是「{top.label}」：{pct(top.cagr)} / {pct(top.mdd)}，2014 年起 {pct(top.later.cagr)} / {pct(top.later.mdd)}。它把股票全押在一个有回填、刚吃过顺风的因子上，又是看过全部组合以后挑的，只作描述。
      </p>

      <h4 className="ss-h3">{d.later.label}</h4>
      <LaterTable d={d} id={id} />

      <h4 className="ss-h3">危机段（累计收益）</h4>
      <CrisisTable d={d} id={id} />

      <h4 className="ss-h3">加入可转债双低（{CN_EXTRA.cbond.from} 至 {CN_EXTRA.cbond.to}）</h4>
      <TableWrap label="可转债段">
        <table className="cs-table" data-testid={`${id}-cbond`}>
          <thead>
            <tr>
              <th scope="col">写法</th>
              <th scope="col" className="num">年化</th>
              <th scope="col" className="num">最大回撤</th>
            </tr>
          </thead>
          <tbody>
            {CN_EXTRA.cbond.rows.map(r => (
              <tr key={r.key}>
                <th scope="row">{CBOND_LABEL[r.key] ?? r.key}</th>
                <td className="num">{pct(r.cagr)}</td>
                <td className="num">{pct(r.mdd)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <p className="ss-p">
        股票部分放三分之一可转债双低后，年化和回撤都改善，方向和你已经在用的规则 ②（转债 5%–10% 卫星）一致，不用改。但这段只有 9 年，没有 2008 和 2015；转债双低只在小资金下成立，前推 L-093 还没到期。
        完整结果见 <code>docs/research/multi-factor-combo-cn-2026-12-16/RESULTS.md</code>。
      </p>
    </article>
  )
}

const CBOND_LABEL: Record<string, string> = {
  H: '持有沪深 300',
  CB: '可转债双低单独',
  C1: 'C1',
  'C1+CB': 'C1，股票三分之一换成转债',
  C2: 'C2',
  'C2+CB': 'C2，股票三分之一换成转债',
}

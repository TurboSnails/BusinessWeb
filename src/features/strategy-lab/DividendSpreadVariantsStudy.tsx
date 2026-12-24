import React from 'react'
import { Link } from 'react-router-dom'
import { TableWrap } from '../../components/ui'
import { fmtPct } from './LabTable'
import audit from '../../../docs/research/three-strategies-2026-12-16/results.json'
import data from './data/dividend-spread-variants.json'

type Pair = { annual: number; mdd: number }
type Grid = Record<string, Record<string, Pair>>

const pair = (p: Pair | undefined): string => (p ? `${fmtPct(p.annual, 2)} / ${fmtPct(p.mdd)}` : '—')

function PairTable({ id, label, grid, rows, cols }: {
  id: string
  label: string
  grid: Grid
  rows: [string, string][]
  cols: [string, string][]
}): JSX.Element {
  return (
    <TableWrap label={label} className="lab-wrap">
      <table className="cs-table lab-table" data-testid={id}>
        <thead>
          <tr><th scope="col" className="lab-sticky">写法</th>{cols.map(([, title]) => <th key={title} scope="col" className="num">{title}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map(([key, title]) => (
            <tr key={key}><th scope="row" className="lab-sticky">{title}</th>{cols.map(([col]) => <td key={col} className="num">{pair(grid[key]?.[col])}</td>)}</tr>
          ))}
        </tbody>
      </table>
    </TableWrap>
  )
}

const DS_ROWS: [string, string][] = [
  ['HOLD', '一直持有沪深 300'],
  ['MIX50', 'MIX50：一直 50% 底仓 + 50% 影子择时（不看股息差）'],
  ['TIMING', '全程影子择时'],
  ['S0', 'S0 原 L-064'],
  ['S1', 'S1 进入高位立即跟影子'],
  ['S2', 'S2 三档（Q70 / Q30）'],
  ['S3', 'S3 低于 5 年中位数就交给影子'],
  ['S4', 'S4 底仓随分位连续变化'],
  ['S5', 'S5 同 S3，用 2005 年起全部历史'],
]
const DS_COLS: [string, string][] = [['full', '2008 起'], ['from2011', '2011 起'], ['from2015', '2015 起'], ['from2020', '2020 起'], ['half1', '前半'], ['half2', '后半']]

const LV_HOLD = '一直持有沪深300'
const LV_ROWS: [string, string][] = [
  [LV_HOLD, '一直持有沪深 300'],
  ['一直持有红利低波', '一直持有红利低波'],
  ['legacy', 'LV-F2 原记录（当日卖出）'],
  ['LV-MIX50：50% 红利低波 + 50% 影子做沪深300', 'LV-MIX50：50% 红利低波 + 50% 影子做沪深 300'],
  ['LV-F2：红利低波 30/50/70% + 其余影子', 'LV-F2：红利低波底仓按息差 30 / 50 / 70%'],
  ['对照 50% 红利低波 + 50% 现金', '对照：50% 红利低波 + 50% 现金'],
]
const LV_COLS: [string, string][] = [['2014 起', '2014 起'], ['2020 起', '2020 起'], ['2023 起', '2023 起'], ['前半 2014-01～2020-06', '前半 2014-01～2020-06'], ['后半 2020-07 起', '后半 2020-07 起']]

function lvGrid(key: 'base' | 'hold' | 'lv' | 'fixed' | 'cashHalf' | 'legacy'): Record<string, Pair> {
  const a = audit.lv.normal
  const windows = {
    '2014 起': a['2013-12-31'],
    '2020 起': a['2019-12-31'],
    '2023 起': a['2022-12-30'],
    '前半 2014-01～2020-06': a.early,
    '后半 2020-07 起': a.late,
  }
  return Object.fromEntries(Object.entries(windows).map(([title, rows]) =>
    [title, { annual: rows[key].ann / 100, mdd: rows[key].dd / 100 }]))
}

export default function DividendSpreadVariantsStudy(): JSX.Element {
  const ds = data.ds as Grid
  const lv: Grid = {
    [LV_HOLD]: lvGrid('hold'),
    '一直持有红利低波': lvGrid('lv'),
    legacy: lvGrid('legacy'),
    'LV-MIX50：50% 红利低波 + 50% 影子做沪深300': lvGrid('fixed'),
    'LV-F2：红利低波 30/50/70% + 其余影子': lvGrid('base'),
    '对照 50% 红利低波 + 50% 现金': lvGrid('cashHalf'),
  }
  const lvF2 = lv['LV-F2：红利低波 30/50/70% + 其余影子']
  const hold = lv[LV_HOLD]
  const replay = data.replay as Record<string, Record<string, number> | number>
  const c1 = replay.C1 as Record<string, number>
  const c2 = replay.C2 as Record<string, number>
  const upper = data.erpEvents.upper
  const avgUpper = upper.reduce((s, e) => s + (e.r250 ?? 0), 0) / upper.filter(e => e.r250 != null).length
  return (
    <article className="ss-section lab-study" id="lab-dividend-spread-variants" aria-labelledby="lab-dividend-spread-variants-title" data-testid="lab-dividend-spread-variants">
      <p className="lab-status">2026-11-30 · 探索 · L-109 → 前推 L-110 · 不改变现行仓位</p>
      <h2 id="lab-dividend-spread-variants-title">股息差 / 股债息差 + 影子择时：多种写法与红利低波底仓</h2>
      <div className="ss-cover lab-answer">
        <p className="ss-cover__summary" data-testid="lab-dividend-spread-variants-scope">全部在已经看过的数据上挑选得出，只是探索，不是样本外确认，不能据此采用。</p>
        <p className="ss-p" data-testid="lab-dividend-spread-variants-answer">
          用股息差或站内股债息差决定底仓、其余交给「择时 + 只认金叉」影子账户，2011 年以后都<strong>打不过不看息差的 MIX50</strong>（一直 50% 底仓 + 50% 影子择时）：息差这一层没有稳定增量。把底仓从沪深 300 换成红利低波后，LV-F2 在 2014 年起年化 {fmtPct(lvF2['2014 起'].annual, 2)}、最大回撤 {fmtPct(lvF2['2014 起'].mdd, 2)}，一直持有沪深 300 为 {fmtPct(hold['2014 起'].annual, 2)} / {fmtPct(hold['2014 起'].mdd)}；但前半段（2014-01～2020-06）年化反而低 {fmtPct(hold['前半 2014-01～2020-06'].annual - lvF2['前半 2014-01～2020-06'].annual, 1)}，优势来自 2020 年下半年以后红利低波的行情。<strong>L-110 自 2026-12-01 起按原规则前推，满 36 个月判定。</strong>
        </p>
      </div>

      <h3 className="ss-h3">一、股息差（252 日还原股息率 − 10 年国债）定底仓：年化 / 最大回撤</h3>
      <p className="ss-p">目标仓位 = 底仓 + (1 − 底仓) × 影子择时持仓；成本单边 0.1%、年费 0.20%、现金 1.5%。窗口 {data.start} 至 {data.end}。</p>
      <PairTable id="lab-dsv-ds" label="股息差五种写法与对照" grid={ds} rows={DS_ROWS} cols={DS_COLS} />
      <p className="ss-p">S3、S5 全期看最好，但优势几乎都来自 2008 年：前半段年化 {fmtPct(ds.S3.half1.annual, 2)}，后半段只有 {fmtPct(ds.S3.half2.annual, 2)}，低于持有的 {fmtPct(ds.HOLD.half2.annual, 2)}；2020 年起落后持有。2021–2024 年国债收益率下行使股息差走高、规则判「便宜」而满仓，段内仍跌 {fmtPct(data.dsCrash.S3['2021–2024'])}。写法是在知道 L-067「2008 年没防住」之后设计的。</p>

      <h3 className="ss-h3">二、站内「股债息差」通道（750 日 ±2σ）</h3>
      <PairTable
        id="lab-dsv-erp"
        label="股债息差通道写法"
        grid={data.erp as Grid}
        rows={[['HOLD', '一直持有沪深 300'], ['MIX50', 'MIX50'], ['P2 ±1σ 三档', '±1σ 三档'], ['P1 中轨上满仓/下跟影子', '中轨上满仓 / 中轨下跟影子'], ['P3 触下轨防守至回中轨', '碰下轨防守至回中轨']]}
        cols={[['2011 起', '2011 起'], ['2015 起', '2015 起'], ['2020 起', '2020 起']]}
      />
      <p className="ss-p">碰上轨（便宜）{upper.length} 次，之后一年沪深 300 平均 {fmtPct(avgUpper)}（任意一天之后一年平均 {fmtPct(data.erpBase['250'])}）；碰下轨（贵）的 2006-11、2014-12 两次正好卖在大牛市前。息差高点和股价低点重合，很大一部分是机械的（盈利收益率 = E ÷ P，股价跌息差就升）。</p>

      <h3 className="ss-h3">三、底仓换成红利低波（H20269）</h3>
      <PairTable id="lab-dsv-lv" label="红利低波底仓写法" grid={lv} rows={LV_ROWS} cols={LV_COLS} />
      <p className="ss-p">红利低波 2013-12 才发布，之前为回填，所以从 2014 年看。L-154 复核中，除原记录外，买卖均在次日收盘执行，按调仓前实际仓位计费。LV-F2 相对「50% 红利低波 + 50% 现金」年化多 2.14 个百分点、回撤浅 0.15 个百分点。这本质上是押红利风格：L-053 已判红利低波「不稳定」，2014–2020 年上半年大盘成长强时它跑输。</p>

      <h3 className="ss-h3" id="lab-lv-timing-forward-title">四、L-110 前推（2026-12-01 起，逐日自动记录）</h3>
      <ol className="ss-list" data-testid="lab-dsv-forward">
        <li><strong>C1 LV-F2：</strong>红利低波底仓按股债息差 z（750 日）定：z ≥ +1 为 70%，z ≤ −1 为 30%，其余 50%，晚一天生效；剩下部分跟沪深 300 影子择时，影子空仓时放现金。<strong>C2 LV-MIX50：</strong>底仓恒 50%。</li>
        <li><strong>判定（满 36 个月，约 2029-12-03）：</strong>年化高于持有沪深 300、最大回撤浅 ≥ 10 个百分点、年化不低于同平均暴露的静态组合，且期间沪深 300 出现过 ≥ 20% 回撤 → 前推确认；年化低 1 个百分点以上、回撤更深或低于静态 1 个百分点以上 → 不成立；没遇到大跌或其余情况满 60 个月（约 2031-12）再判一次。</li>
        <li><strong>事先预期：</strong>在已见的 {String(replay.windows)} 个历史 36 个月窗口里，C1 确认 {c1['确认']} / 不成立 {c1['不成立']} / 不确定 {c1['不确定']}，C2 确认 {c2['确认']} / 不成立 {c2['不成立']} / 不确定 {c2['不确定']}——结果几乎完全取决于那三年红利是否强于大盘，约一半机会。</li>
        <li>每日读数、净值和判定进度见 <Link to="/invest/strategy-lab?tab=forward">哪天出结果</Link>。只记录，不输出买卖指令。</li>
      </ol>
    </article>
  )
}

import React from 'react'
import { TableWrap } from '../../components/ui'
import { fmtNum, fmtPct } from './LabTable'
import data from './data/insider-buyback-cn.json'

/** L-054 A 股董监高聚集买入（E1）与回购完成（E2）：两个都不通过。数字来自 docs/research/insider-buyback-cn-2026-11-28/results.json（export-ui.mjs 导出；独立第二实现逐项一致） */

function Mark({ ok }: { ok: boolean }): JSX.Element {
  return <span className={`lab-tag ${ok ? 'lab-tag--pass' : 'lab-tag--fail'}`}>{ok ? '过' : '没过'}</span>
}

const pct = (x: number, d = 2): string => fmtPct(x, d)
const spct = (x: number, d = 2): string => fmtPct(x, d, true)
const int = (n: number): string => n.toLocaleString('en-US')

interface Perf { ann: number; mdd: number }
interface Cand {
  ct: { all: { mean: number; t: number }; explore: { mean: number; t: number }; validate: { mean: number; t: number; p: number; months: number }; firstHalf: number; secondHalf: number }
  holmP: number
  portfolio: { M: Perf; S20: Perf; S20val: Perf; slip2xAnn: number; poolEqualWeight: Perf; H00985: Perf }
  abandonRatio: number
  events: { abandoned: number }
  gates: Record<'G1' | 'G2' | 'G3' | 'G4' | 'G5' | 'G6', boolean>
}

type GateKey = keyof Cand['gates']
const GATES: { key: GateKey; label: string; need: string; actual: (c: Cand, x: 'E1' | 'E2') => string }[] = [
  {
    key: 'G1', label: '留出股票上的超额是不是碰巧',
    need: '留出的 30% 股票上，每月超额 > 0，且 p 值（碰巧看到这么大超额的概率，两个候选一起校正后）< 0.05',
    actual: c => `每月 ${spct(c.ct.validate.mean, 2)}，p = ${fmtNum(c.holmP, 2)}（${c.ct.validate.months} 个月）`,
  },
  {
    key: 'G2', label: '两堆股票方向一致',
    need: '另外 70% 股票上每月超额 > 0，且留出股票上的超额不低于它的一半',
    actual: c => `70% 那堆 ${spct(c.ct.explore.mean, 2)}，留出 ${spct(c.ct.validate.mean, 2)}`,
  },
  {
    key: 'G3', label: '年化收益高于市场',
    need: '组合、只用留出股票的组合，年化都高于市场',
    actual: c => `${pct(c.portfolio.S20.ann)}、${pct(c.portfolio.S20val.ann)}，市场 ${pct(c.portfolio.M.ann)}`,
  },
  {
    key: 'G4', label: '最大回撤比市场浅',
    need: '组合、只用留出股票的组合，最大回撤（从最高点跌到最低点的幅度）都比市场浅',
    actual: c => `${pct(c.portfolio.S20.mdd)}、${pct(c.portfolio.S20val.mdd)}，市场 ${pct(c.portfolio.M.mdd)}`,
  },
  {
    key: 'G5', label: '前后两半都成立',
    need: '每月超额在前半段、后半段都 > 0；高管买入另要求去掉 2015 年下半年救市期间的事件后，年化仍高于市场、回撤不比市场深、每月超额仍 > 0',
    actual: (c, x) => x === 'E1'
      ? `前半 ${spct(c.ct.firstHalf, 2)}、后半 ${spct(c.ct.secondHalf, 2)}；去掉后年化 ${pct(data.E1.portfolio.S20ex2015H2.ann)}、回撤 ${pct(data.E1.portfolio.S20ex2015H2.mdd)}、每月超额 ${spct(data.E1.ct.ex2015H2, 2)}`
      : `前半 ${spct(c.ct.firstHalf, 2)}、后半 ${spct(c.ct.secondHalf, 2)}`,
  },
  {
    key: 'G6', label: '买得进、成本加倍也不怕',
    need: '因涨停或停牌买不进而放弃的事件 ≤ 10%；滑点（成交价比开盘价差的那一点）加倍后年化仍高于市场',
    actual: c => `放弃 ${pct(c.abandonRatio)}（${c.events.abandoned} 个）；滑点加倍年化 ${pct(c.portfolio.slip2xAnn)}`,
  },
]

export default function InsiderBuybackCnStudy(): JSX.Element {
  const { E1, E2, sanity: sn, replication: rp, power } = data
  const c1: Cand = E1
  const c2: Cand = E2
  const perfRows: { label: string; note?: string; get: (c: Cand) => Perf }[] = [
    { label: '组合（全部股票的事件）', note: '每个事件一份，不足 20 个时其余的钱买市场；扣全部成本', get: c => c.portfolio.S20 },
    { label: '组合（只用留出的 30% 股票）', get: c => c.portfolio.S20val },
    { label: '市场', note: '沪深全部 A 股按流通市值加权，不扣成本；判定用', get: c => c.portfolio.M },
    { label: '官方中证全指（含分红）', note: '只作参照', get: c => c.portfolio.H00985 },
    { label: '同一批可买股票等权', note: '同样偏中小盘，只作参照', get: c => c.portfolio.poolEqualWeight },
  ]
  return (
    <article className="ss-section lab-study" id="lab-insider-buyback-cn" aria-labelledby="lab-insider-buyback-cn-title" data-testid="lab-insider-buyback-cn">
      <p className="lab-status">{data.date} · 已完成 · {data.id} · 不通过 · 不建立前推记录 · 不改仓位规则</p>
      <h2 id="lab-insider-buyback-cn-title">A 股高管集体买入与回购完成：跟着买能不能跑赢市场、回撤还更小</h2>
      <div className="ss-cover lab-answer" data-testid="lab-insider-buyback-cn-answer">
        <p className="ss-cover__kicker">一句话</p>
        <p className="ss-cover__summary">
          L-054 在 2010–2023 年（E2 为 2019–2023 年）的 A 股上检验了「董监高聚集买入后买入持有 6 个月」（E1）与「回购完成后买入持有 12 个月」（E2），扣费后的组合年化 E1 {pct(E1.portfolio.S20.ann)} 对市场 {pct(E1.portfolio.M.ann)}、E2 {pct(E2.portfolio.S20.ann)} 对市场 {pct(E2.portfolio.M.ann)}，最大回撤 E1 {pct(E1.portfolio.S20.mdd)} 对 {pct(E1.portfolio.M.mdd)}、E2 {pct(E2.portfolio.S20.mdd)} 对 {pct(E2.portfolio.M.mdd)}；30% 留出股票上对同市值、同前期涨跌的配对股票每月超额 E1 {spct(E1.ct.validate.mean)}（Holm 后 p = {fmtNum(E1.holmP, 2)}）、E2 {spct(E2.ct.validate.mean)}（Holm 后 p = {fmtNum(E2.holmP, 2)}）。结论：E1 {E1.verdict}，E2 {E2.verdict}。这是用过的价格数据上的样本内加截面留出证据，通过也要前推 3 年才能谈采用。
        </p>
        <p className="ss-p">
          用白话说：公司的董事、监事、高管（合称「董监高」）几个人一起在市场上买自家股票，或者公司做完一次不小的回购，之后跟着买入并持有，<strong>没有看到「扣掉成本后既比市场赚得多、又比市场跌得少」的证据</strong>。高管集体买入这一条收益确实更高，但跌起来比市场更深，而且在专门留出来验证的那 30% 股票上，多出来的收益不能排除是碰巧；回购完成这一条在留出股票上反而略差。
        </p>
        <p className="ss-p">
          「不通过」应读作<strong>「没看到」，不是「证明无效」</strong>。两个都只登记，不建立前推记录，不改综合策略和仓位规则。
        </p>
      </div>
      <p className="ss-p">
        检验的写法（都在看任何收益之前写死，之后没有调过）：<strong>E1 高管集体买入</strong>——同一家公司 30 天内有 ≥ 2 名董监高（亲属算同一人）在公开市场买入、合计 ≥ 100 万元，公告后下一个交易日开盘买入，持有 {E1.holdDays} 个交易日（约 {E1.holdMonths} 个月）。<strong>E2 回购完成</strong>——公司完成的回购实际达到总股本的 1% 以上、且目的不只是给员工发股票，完成公告后下一个交易日买入，持有 {E2.holdDays} 个交易日（约 {E2.holdMonths} 个月）。开盘涨停或停牌买不进就顺延，连续 6 个交易日买不进就放弃；扣佣金、印花税和按成交额分档的滑点。
      </p>
      <p className="ss-p">
        比什么：一是和<strong>市场</strong>比年化收益与最大回撤；二是和<strong>配对股票</strong>比——事件当天市值差不多大、过去 120 个交易日涨跌幅也差不多的其他股票。用配对股票，是为了把「小盘股本来就涨得多」「跌多了本来就会反弹」这两件事扣掉，只看事件本身有没有用。事件股票每月比配对股票多赚的部分，下面叫「每月超额」。股票按代码固定分成 70% 和 30% 两堆，30% 那堆是<strong>留出股票</strong>，作为主要的判定依据。
      </p>
      <h3 className="ss-h3">六条门槛：要求与实际（全部过才算通过）</h3>
      <TableWrap label="高管集体买入与回购完成的判定门槛" className="lab-wrap">
        <table className="cs-table lab-table" data-testid="lab-insider-buyback-cn-gates">
          <thead>
            <tr>
              <th scope="col" className="lab-sticky">条件<span className="lab-th-sub">门槛</span></th>
              <th scope="col" className="num">E1 高管集体买入<span className="lab-th-sub">{E1.window[0]} 至 {E1.window[1]}</span></th>
              <th scope="col" className="num">E2 回购完成<span className="lab-th-sub">{E2.window[0]} 至 {E2.window[1]}</span></th>
            </tr>
          </thead>
          <tbody>
            {GATES.map(g => (
              <tr key={g.key}>
                <th scope="row" className="lab-sticky">{g.label}<span className="lab-rule">{g.need}</span></th>
                <td className="num"><Mark ok={c1.gates[g.key]} /><span className="lab-th-sub">{g.actual(c1, 'E1')}</span></td>
                <td className="num"><Mark ok={c2.gates[g.key]} /><span className="lab-th-sub">{g.actual(c2, 'E2')}</span></td>
              </tr>
            ))}
            <tr>
              <th scope="row" className="lab-sticky">结论<span className="lab-rule">只有两档：六条全过为「通过（进入前推）」，其余一律「不通过」</span></th>
              <td className="num"><strong>{E1.verdict}</strong></td>
              <td className="num"><strong>{E2.verdict}</strong></td>
            </tr>
          </tbody>
        </table>
      </TableWrap>
      <h3 className="ss-h3">年化收益与最大回撤：组合对市场</h3>
      <TableWrap label="组合与市场的年化收益和最大回撤" className="lab-wrap">
        <table className="cs-table lab-table" data-testid="lab-insider-buyback-cn-perf">
          <thead>
            <tr>
              <th scope="col" className="lab-sticky">&nbsp;</th>
              <th scope="col" className="num">E1 年化</th>
              <th scope="col" className="num">E1 最大回撤</th>
              <th scope="col" className="num">E2 年化</th>
              <th scope="col" className="num">E2 最大回撤</th>
            </tr>
          </thead>
          <tbody>
            {perfRows.map(row => (
              <tr key={row.label}>
                <th scope="row" className="lab-sticky">{row.label}{row.note ? <span className="lab-rule">{row.note}</span> : null}</th>
                <td className="num">{pct(row.get(c1).ann)}</td>
                <td className="num">{pct(row.get(c1).mdd)}</td>
                <td className="num">{pct(row.get(c2).ann)}</td>
                <td className="num">{pct(row.get(c2).mdd)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <p className="ss-p">
        高管集体买入的组合年化比市场高约 {fmtNum((E1.portfolio.S20.ann - E1.portfolio.M.ann) * 100, 1)} 个百分点，但最大回撤深约 {fmtNum((E1.portfolio.M.mdd - E1.portfolio.S20.mdd) * 100, 1)} 个百分点（{E1.portfolio.S20.peak} 到 {E1.portfolio.S20.trough}）：这些股票以中小盘为主，那几年跌得比大盘多。回购完成的组合年化虽然高于市场，却不如「同一批可买股票等权」（{pct(E2.portfolio.poolEqualWeight.ann)}），这点优势更像是买了中小盘带来的，不是回购本身；高管集体买入对等权仍高约 {fmtNum((E1.portfolio.S20.ann - E1.portfolio.poolEqualWeight.ann) * 100, 1)} 个百分点，但回撤这一关过不了。
      </p>
      <h3 className="ss-h3">「不通过」怎么读</h3>
      <ul className="ss-list" data-testid="lab-insider-buyback-cn-read">
        <li><strong>高管集体买入：方向对，证据不够。</strong>全部股票一起看，事件股票平均每月比配对股票多 {pct(E1.ct.all.mean)}（70% 那堆 {pct(E1.ct.explore.mean)}，留出那堆 {pct(E1.ct.validate.mean)}）。但留出那堆校正后的 p 值是 {fmtNum(E1.holmP, 2)}——大致意思是「就算事件完全没用，也有两三成的机会碰巧看到这么大的数」，远高于 5% 的门槛。</li>
        <li><strong>这项检验本来就不容易过。</strong>留出股票里同时在持的事件平均只有 {fmtNum(E1.extra.meanEventsValidate, 0)} 个（中位数 {fmtNum(E1.extra.medianEventsValidate, 0)} 个），每月超额上下波动约 {pct(E1.extra.ctStdValidate, 1)}。事先估过：真实效应要到每月约 {pct(power.E1.mde, 1)} 才有八成把握过关；即使真有每月 0.5% 的效应，高管买入也只有约 {fmtNum(power.E1.passAtHalfPct * 100, 0)}% 的把握通过。所以没过不等于没用，只是这份数据分辨不出来。</li>
        <li><strong>回撤这一条是实打实没过。</strong>目标是「比市场赚得多、还比市场跌得少」，而两条的最大回撤都比市场深；换成官方中证全指来比，高管买入的回撤仍然更深。</li>
        <li><strong>回购完成：没看到效应。</strong>全部股票每月超额 {spct(E2.ct.all.mean, 2)}，留出股票 {spct(E2.ct.validate.mean, 2)}；只用留出股票的组合年化 {pct(E2.portfolio.S20val.ann)}，低于市场的 {pct(E2.portfolio.M.ann)}。</li>
      </ul>
      <h3 className="ss-h3">必须一起读的限制</h3>
      <ul className="ss-list" data-testid="lab-insider-buyback-cn-limits">
        <li><strong>约四分之一的事件没算进去：</strong>高管买入 {int(E1.events.inWindow)} 个事件里有 {E1.events.outOfUniverse} 个（{pct(E1.extra.outOfUniverseShare, 0)}）、回购 {int(E2.events.inWindow)} 个里有 {E2.events.outOfUniverse} 个（{pct(E2.extra.outOfUniverseShare, 0)}）发生在市值最小的 30% 股票或成交太少、停牌的股票上，按事先的规则不进主口径——这类股票很难按假设的价格买到。实际采用高管买入 {int(E1.events.used)} 个、回购 {E2.events.used} 个。</li>
        <li><strong>市值是估算的：</strong>流通市值由成交量和换手率反推（中位误差约 0.7%），「最小 30%」和配对用的市值分档都依赖它。自建的市场与官方中证全指的月收益相关系数 {fmtNum(sn.mVsH00985Corr, 3)}，刚过事先定的 0.98 核对线，年化只差 {fmtNum(sn.mMinusH00985Ann * 100, 2)} 个百分点。</li>
        <li><strong>换手高、成本不低：</strong>按规则，在持的事件一有进出就把所有持仓调回等权，高管买入的组合一年单边换手约 {fmtNum(E1.extra.turnoverPerYear, 1)} 倍，成本每年约 {pct(E1.extra.costPerYear, 1)}（不扣成本年化 {pct(E1.portfolio.noCostAnn, 1)}）。</li>
        <li><strong>是「用过的数据」上的结果：</strong>2007–2023 年的 A 股价格在本站多项研究里用过，小盘股强、2015 年股灾与救市都是已知的事。把 30% 股票留出来能防「只对少数股票成立」，防不了「刚好赶上好年份」。</li>
        <li><strong>事件数据本身有瑕疵：</strong>上交所的记录分不开大宗交易；约 9% 的买入申报没有公告日，按规定期限保守推后；回购表没有完成公告日，一半以上按完成日后第 3 个交易日算。换几种写法重算，结论不变。</li>
        <li>两套独立写的程序（互相看不到对方）{rp.fields} 个判定数字全部一致，其中 {rp.readingsRuled} 处规则没写死的地方出数后由复核人裁定统一；这只说明没算错，不说明结论可靠。</li>
      </ul>
      <h3 className="ss-h3">数据来源</h3>
      <ul className="ss-list" data-testid="lab-insider-buyback-cn-sources">
        <li>高管买卖：上交所、深交所的董监高持股变动公开记录，<strong>含后来退市的公司</strong>（现成的数据表不含退市股，会把「买入后公司出事」的情况漏掉）；公告日取自巨潮资讯。回购：东方财富回购方案表。都只取到 2023-10-31。</li>
        <li>价格：本站因子数据层的 A 股日线（含退市股），只读到 2023-10-31；2023-11 以后的数据留给别的确认检验，这次没有读。市场核对用中证指数官网的沪深 300、中证全指全收益。</li>
      </ul>
      <h3 className="ss-h3">处理</h3>
      <ul className="ss-list">
        <li>不通过：只登记，不建立前推记录，不输出买卖指令，综合策略与仓位规则不变。</li>
        <li>{data.cooldownUntil} 前不在同一批数据上试这道题的变体（换人数、金额、时间窗口、持有期、回购比例、分散下限、配对方式）。</li>
        <li>顺带看过的几项（大股东减持与增持、回购预案、限售股解禁、高管集体卖出、大宗交易买入）也都没有看到可用的信号，只作描述。</li>
        <li>历史统计，不构成买卖建议。</li>
      </ul>
      <p className="ss-p lab-rule">登记簿 {data.id} · 预注册、结果与两份口径澄清在 docs/research/insider-buyback-cn-2026-11-28/。</p>
    </article>
  )
}

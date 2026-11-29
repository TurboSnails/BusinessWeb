import React from 'react'
import { TableWrap } from '../../components/ui'
import { fmtNum, fmtPct } from './LabTable'
import data from './data/divergent-cn-select.json'

const GATES = [
  { id: 'G1', name: '夏普比同平均仓位高 ≥ 0.05' },
  { id: 'G2', name: '最大回撤不深超过 1 个百分点，大跌段少跌' },
  { id: 'G3', name: '前后两半都更好' },
  { id: 'G4', name: '胜过随机错开时点（校正后 p ≤ 0.10）' },
  { id: 'G5', name: '交易成本加倍仍更好' },
  { id: 'G6', name: '去掉 2015-07 至 2016-06 仍更好' },
  { id: 'G7', name: '换成中证 500 仍更好' },
] as const

const LOWVOL_NAMES: Record<string, string> = {
  hold300: '一直沪深 300',
  holdLowvol: '一直红利低波',
  mix5050: '各一半',
  E1_styleMom: '风格动量择时（红利低波近 12 个月跑赢就持有）',
  E2_trend: '大盘趋势择时（沪深 300 跌破 10 个月均线改持红利低波）',
  E3_erp: '股债性价比择时（便宜持沪深 300，否则红利低波）',
}

type Cand = (typeof data.candidates)[number]

function Mark({ ok }: { ok: boolean }): JSX.Element {
  return <span className={`lab-tag ${ok ? 'lab-tag--pass' : 'lab-tag--fail'}`}>{ok ? '过' : '不过'}</span>
}

const sharpeLine = (s: { sharpe: number; ann: number; mdd: number }): string => `${fmtNum(s.sharpe)}（年化 ${fmtPct(s.ann, 2)}，回撤 ${fmtPct(s.mdd)}）`

export default function DivergentCnSelectStudy(): JSX.Element {
  const [c1, c2] = data.candidates as [Cand, Cand]
  const t1 = c1.tierIndexReturn as Record<string, { periods: number; mean: number }>
  const t2 = c2.tierIndexReturn as Record<string, { periods: number; mean: number }>
  return (
    <article className="ss-section lab-study" id="lab-divergent-cn-select" aria-labelledby="lab-divergent-cn-select-title" data-testid="lab-divergent-cn-select">
      <p className="lab-status">2026-11-30 · L-076 · 发散再研究 · 两个确认候选都不通过 · 不改仓位规则</p>
      <h3 id="lab-divergent-cn-select-title">A 股选股与防守资产的发散再研究：把高管买入从「买哪只」挪到「什么时候买」</h3>

      <div className="ss-cover lab-answer" data-testid="lab-divergent-cn-select-answer">
        <p className="ss-cover__kicker">一句话</p>
        <p className="ss-cover__summary">
          没有找到更好的。全市场董监高净买入广度做三档仓位（C1），同平均仓位下夏普 {fmtNum(c1.S.sharpe)} 对 {fmtNum(c1.X.sharpe)}，
          最大回撤 {fmtPct(c1.S.mdd, 2)} 对 {fmtPct(c1.X.mdd, 2)}；高管集体买入扎堆后满仓半年（C2），夏普 {fmtNum(c2.S.sharpe)} 对 {fmtNum(c2.X.sharpe)}。
          七道门槛一道都没过，两个都「{c1.level}」。
        </p>
        <p className="ss-p">
          方向反了：内部人集体买入之后的几个月，沪深 300 平均是跌的（C1 满仓期平均每月 {fmtPct(t1['1.00'].mean, 2)}，半仓期反而 {fmtPct(t1['0.50'].mean, 2, true)}）。
          A 股高管大涨时卖、大跌后买，但买得太早，2015 年 8 月和 2016 年 1 月两轮下跌都落在满仓期里。
          红利低波的几种择时也没有超过「一直拿红利低波」。好处来自拿什么，不来自什么时候拿。
        </p>
      </div>

      <h4 className="ss-h3">为什么这样发散</h4>
      <ul className="ss-list" data-testid="lab-divergent-cn-select-diagnosis">
        <li><strong>原来四项研究里有信息的都是截面信号</strong>：反弹股之后确实跑输、高管买入股每月多 0.39%、红利低波在 2021–2023 年大幅跑赢。用户要的却是时间上的回撤更小，截面信号对它帮不上什么忙。</li>
        <li><strong>红利低波的少亏几乎全来自 2021–2023 一次风格切换</strong>；高管买入股回撤更深，是因为中小盘在 2015–2018 年整体下跌。</li>
        <li><strong>高管买入事件在时间上扎堆</strong>（2015 年 7 月一个月 232 个），而且多在大跌之后。美国文献发现内部人「总体」净买入领先大盘，所以这次把它当成大盘择时信号来检验。</li>
      </ul>

      <h4 className="ss-h3">两个确认候选（{data.window.start} 至 {data.window.end}，沪深 300 全收益，扣费）</h4>
      <TableWrap label="两个确认候选与同平均仓位对照">
        <table className="cs-table" data-testid="lab-divergent-cn-select-candidates">
          <thead>
            <tr>
              <th scope="col">写法</th>
              <th scope="col" className="num">平均仓位</th>
              <th scope="col" className="num">年化</th>
              <th scope="col" className="num">夏普</th>
              <th scope="col" className="num">最大回撤</th>
              <th scope="col" className="num">同仓位对照的夏普 / 回撤</th>
              <th scope="col">结论</th>
            </tr>
          </thead>
          <tbody>
            {[c1, c2].map(c => (
              <tr key={c.id}>
                <th scope="row">{c.name}<span className="lab-th-sub">{c.rule}</span></th>
                <td className="num">{fmtPct(c.wbar)}</td>
                <td className="num">{fmtPct(c.S.ann, 2)}</td>
                <td className="num">{fmtNum(c.S.sharpe)}</td>
                <td className="num">{fmtPct(c.S.mdd, 2)}</td>
                <td className="num">{fmtNum(c.X.sharpe)} / {fmtPct(c.X.mdd, 2)}</td>
                <td>{c.level}</td>
              </tr>
            ))}
            <tr>
              <th scope="row">一直满仓沪深 300（参考）</th>
              <td className="num">100%</td>
              <td className="num">{fmtPct(c1.hold.ann, 2)}</td>
              <td className="num">{fmtNum(c1.hold.sharpe)}</td>
              <td className="num">{fmtPct(c1.hold.mdd, 2)}</td>
              <td className="num">—</td>
              <td>—</td>
            </tr>
          </tbody>
        </table>
      </TableWrap>

      <TableWrap label="七道门槛逐项">
        <table className="cs-table" data-testid="lab-divergent-cn-select-gates">
          <thead>
            <tr>
              <th scope="col">门槛</th>
              <th scope="col">C1</th>
              <th scope="col">C2</th>
            </tr>
          </thead>
          <tbody>
            {GATES.map(g => (
              <tr key={g.id}>
                <th scope="row">{g.name}</th>
                <td><Mark ok={c1.gates[g.id]} /></td>
                <td><Mark ok={c2.gates[g.id]} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <p className="ss-p">
        夏普差 C1 {fmtNum(c1.dSharpe)}、C2 {fmtNum(c2.dSharpe)}；前后两半 C1 {fmtNum(c1.halves.H1)} / {fmtNum(c1.halves.H2)}，C2 {fmtNum(c2.halves.H1)} / {fmtNum(c2.halves.H2)}；
        随机错开时点的 p 值 {fmtNum(c1.placeboP, 2)} / {fmtNum(c2.placeboP, 2)}；去掉 2015 年救市与熔断那一年仍为 {fmtNum(c1.ex2015)} / {fmtNum(c2.ex2015)}；
        换成中证 500 为 {fmtNum(c1.csi500)} / {fmtNum(c2.csi500)}。C2 的 {data.waves.length} 次浪潮从 {data.waves[0]} 到 {data.waves[data.waves.length - 1]}。
        浪潮后满仓的 {t2['1.00'].periods} 个月，沪深 300 平均每月 {fmtPct(t2['1.00'].mean, 2)}，其余月份 {fmtPct(t2['0.75'].mean, 2, true)}。
      </p>

      <h4 className="ss-h3">探索（看过数据后的试验，只报告，不能据此采用）</h4>
      <TableWrap label="红利低波的三种择时与一直持有的夏普">
        <table className="cs-table" data-testid="lab-divergent-cn-select-lowvol">
          <thead>
            <tr>
              <th scope="col">写法</th>
              <th scope="col" className="num">2014–2023</th>
              <th scope="col" className="num">2006–2013（回填）</th>
              <th scope="col" className="num">2023-11 至 2026-11</th>
            </tr>
          </thead>
          <tbody>
            {data.lowvol.map(row => (
              <tr key={row.id}>
                <th scope="row">{LOWVOL_NAMES[row.id]}</th>
                <td className="num">{fmtNum(row.W1)}</td>
                <td className="num">{fmtNum(row.backfill)}</td>
                <td className="num">{fmtNum(row.recent)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <ul className="ss-list" data-testid="lab-divergent-cn-select-explore">
        <li><strong>红利低波择时</strong>：风格动量和一直拿红利低波几乎打平，回填期明显更差；大盘趋势、股债性价比三段都更差。这三种写法都在 L-053 的冷却期内，本来也只能探索。</li>
        <li><strong>分工合成</strong>（内部人信号高持中证 500、低持红利低波、其余沪深 300）：夏普 {sharpeLine(data.e4.divide)}；三者等权一直持有 {sharpeLine(data.e4.eq3)}。信号本身扣分。</li>
        <li><strong>高管买入股 + 大盘趋势</strong>（月度近似、毛收益）：一直持有 {sharpeLine(data.e5.always)}；趋势向下改持红利低波 {sharpeLine(data.e5.trendLowvol)}，改持现金 {sharpeLine(data.e5.trendCash)}。回撤只少了几个百分点，收益下降更多。</li>
        <li><strong>主线行业 + 趋势</strong>（10 个中证行业里最强 2 个，2014–2023）：{sharpeLine(data.e6.topTrend)}，不加趋势 {sharpeLine(data.e6.topNoTrend)}，10 行业等权 {sharpeLine(data.e6.ew10)}。夏普略高于等权，回撤比沪深 300 深约 10 个百分点。</li>
        <li><strong>参数网格</strong>：C1 换聚合月数、窗口、阈值共 {data.e8.cells} 格，只有 {data.e8.positive} 格夏普差为正（最好 {fmtNum(data.e8.best)}）；C2 共 {data.e9.cells} 格，{data.e9.positive} 格为正（最好 {fmtNum(data.e9.best)}，几乎一直满仓）。不是参数选得不好。</li>
        <li><strong>死猫跳反弹股当做空端</strong>：没有回测。A 股个股融券难、成本高，做空端不可执行；只当低配名单的话，L-051 已经显示权重太小、扣成本不赚。</li>
      </ul>

      <h4 className="ss-h3">局限</h4>
      <ul className="ss-list" data-testid="lab-divergent-cn-select-limits">
        <li>指数行情 2008–2023 年站内用过很多次，2015 年救市时监管层号召董监高增持也是已知的；这类历史最高只能到「历史未证伪」，这次连证伪这一关都没过。</li>
        <li>巨潮的董监高库不含退市股（约 7% 的公司缺失）；高管聚集买入事件表含退市股。没有读 2023-11 以后的董监高数据（因子实验室锁箱期）。</li>
        <li>独立第二实现重算主要数字 {data.crosscheck.fields} 项，{data.crosscheck.mismatches === 0 ? '全部一致' : `${data.crosscheck.mismatches} 项不一致`}。预注册在算任何收益前提交（{data.specCommit}）。</li>
      </ul>
      <p className="ss-p">
        处理：只登记，不建前推记录，不改综合策略、说明书或持仓；2027-02-28 前不在同一数据上试这两个写法的参数变体。完整记录见 docs/research/divergent-cn-select-2026-11-30/。历史统计，不构成买卖建议。
      </p>
    </article>
  )
}

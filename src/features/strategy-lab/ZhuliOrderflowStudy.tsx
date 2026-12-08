import React from 'react'
import { TableWrap } from '../../components/ui'

/** L-143 R16「主力痕迹」：三条能测的假设都不通过。数字照抄 docs/research/zhuli-orderflow-2026-12-08/RESULTS.md */

const UNTESTABLE: { claim: string; why: string }[] = [
  { claim: '托单、压单、夹板、冰山单', why: '要历史五档和逐笔委托，我们没有；挂单可以撤，虚假申报还是证监会处罚过的操纵手法。' },
  { claim: '对倒、试盘、洗盘', why: '没有能被证伪的定义：涨了说是吸筹成功，没涨说是还没吸完。对倒本身也违法。' },
  { claim: '平台上的「主力净流入」', why: '只是按单笔金额切出来的标签，不是主力身份；历史只有约 120 个交易日，还落在锁箱里。' },
  { claim: '筹码分布推算', why: '是用换手率模型推出来的，不是真实持仓。' },
]

interface Row {
  name: string
  hold: string
  zone: string
  n: string
  mean: string
  ctrl: string
  exNet: string
  t: string
  verdict?: string
}

const ROWS: Row[] = [
  { name: 'H1 股东户数降 ≥ 10% 且连降 2 期', hold: '60 日', zone: '探索', n: '4283', mean: '+3.95%', ctrl: '+3.33%', exNet: '+0.62%', t: '+1.21', verdict: '第 1 关不过（t < 2.25）' },
  { name: '', hold: '', zone: '验证', n: '1807', mean: '+4.23%', ctrl: '+3.30%', exNet: '+0.93%', t: '+1.39' },
  { name: 'H2 龙虎榜机构净买 ≥ 成交额 5%、≥ 2 家、未封涨停', hold: '5 日', zone: '探索', n: '1799', mean: '+0.23%', ctrl: '+0.66%', exNet: '−0.43%', t: '−1.79', verdict: '第 1 关不过（为负）' },
  { name: '', hold: '', zone: '验证', n: '700', mean: '−0.50%', ctrl: '+0.39%', exNet: '−0.90%', t: '−2.29' },
  { name: 'H3 龙虎榜机构净卖 ≥ 成交额 5%、≥ 2 家（回避）', hold: '10 日', zone: '探索', n: '4222', mean: '−0.59%', ctrl: '+0.64%', exNet: '−1.23%', t: '−3.06', verdict: '第 1、3 关过；验证第 2 关不过（|t| < 2）' },
  { name: '', hold: '', zone: '验证', n: '1823', mean: '−0.12%', ctrl: '+0.77%', exNet: '−0.88%', t: '−1.50' },
]

export default function ZhuliOrderflowStudy(): JSX.Element {
  return (
    <article className="ss-section lab-study" id="lab-zhuli-orderflow" aria-labelledby="lab-zhuli-orderflow-title" data-testid="lab-zhuli-orderflow">
      <p className="lab-status">2026-12-08 · 已完成 · L-143 · 不通过 · 不写预注册 · 不改仓位规则</p>
      <h2 id="lab-zhuli-orderflow-title">主力痕迹：盘口和公开数据里，能不能读出主力意图、跟着买还赚钱？</h2>
      <div className="ss-cover lab-answer" data-testid="lab-zhuli-orderflow-answer">
        <p className="ss-cover__kicker">一句话</p>
        <p className="ss-cover__summary">
          没找到能读出主力意图、跟着买、扣完成本还赚钱的信号。能测的三条（股东户数连降、龙虎榜机构净买、机构净卖）都没过关；跟着龙虎榜机构买，扣成本后验证区比拿着同类股票少赚 0.90%。只有「回避」这个方向稳定：机构大额净卖之后，股票跑输同类。但回避不产生收益，验证区也不显著。
        </p>
      </div>
      <p className="ss-p">
        起因是一个问题：盘口上能不能看出主力吸筹、拉升的整个意图，散户读出来再跟着吃肉。我们先查了文献，再请三位立场不同的 agent（盘口派交易员、怀疑派量化、微观结构与监管）各讨论两轮，取交集定出规则。规则和阈值在看任何收益之前就冻结了。
      </p>

      <h3 className="ss-h3">哪些说法没法测，为什么</h3>
      <TableWrap label="没法测的说法" className="lab-wrap">
        <table className="cs-table lab-table" data-testid="lab-zhuli-orderflow-untestable">
          <thead>
            <tr>
              <th scope="col" className="lab-sticky">说法</th>
              <th scope="col">为什么不测</th>
            </tr>
          </thead>
          <tbody>
            {UNTESTABLE.map(u => (
              <tr key={u.claim}>
                <th scope="row" className="lab-sticky">{u.claim}</th>
                <td>{u.why}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <p className="ss-p">这些说法里能检验的部分，只能从今天起自己存盘口快照，往后看。短期内给不出答案。</p>

      <h3 className="ss-h3">能测的三条：判定</h3>
      <p className="ss-p">
        读法：「对照」是同一天、同市值档、同近 20 日涨幅档的全部合格股票，同样次日开盘买、持有同样天数的平均收益，也就是「什么都不做，拿着同类股票」会赚多少。「比对照」是照信号买、扣掉佣金、印花税和滑点之后，比对照多赚多少；为正才算有用。探索区是 2023-10 以前、按代码哈希取的 70% 股票；验证区是另外 30%，只跑一次。
      </p>
      <TableWrap label="三条假设的判定" className="lab-wrap">
        <table className="cs-table lab-table" data-testid="lab-zhuli-orderflow-verdicts">
          <thead>
            <tr>
              <th scope="col" className="lab-sticky">假设<span className="lab-th-sub">持有</span></th>
              <th scope="col">区</th>
              <th scope="col" className="num">笔数</th>
              <th scope="col" className="num">扣成本平均收益</th>
              <th scope="col" className="num">对照</th>
              <th scope="col" className="num">比对照（扣成本）</th>
              <th scope="col" className="num">t</th>
              <th scope="col">判定</th>
            </tr>
          </thead>
          <tbody>
            {ROWS.map((r, i) => (
              <tr key={i}>
                <th scope="row" className="lab-sticky">{r.name}{r.hold ? <span className="lab-th-sub">持有 {r.hold}</span> : null}</th>
                <td>{r.zone}</td>
                <td className="num">{r.n}</td>
                <td className="num">{r.mean}</td>
                <td className="num">{r.ctrl}</td>
                <td className="num"><strong>{r.exNet}</strong></td>
                <td className="num">{r.t}</td>
                <td>{r.verdict ?? ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <ul className="ss-list">
        <li><strong>H1 股东户数：</strong>方向是正的，但 60 天只多 +0.62%，45% 的笔数跑赢对照，统计上和 0 分不开。</li>
        <li><strong>H2 机构净买：</strong>不扣成本时和对照差不多（+0.13%），一买一卖约 0.55% 的成本就把它变成亏损。</li>
        <li><strong>H3 机构净卖：</strong>逐年 18 年里 14 年为负，换门槛和持有期方向都一致；但验证区只有 −0.36%（不扣成本）、t −1.50，不够显著，只能当回避参考。</li>
        <li>第二套独立写的程序在事先定的容差内复现了三条结果。</li>
      </ul>

      <h3 className="ss-h3">报告项里最有信息量的三条</h3>
      <p className="ss-p">这些只报告、不参与判定，也不用来挑参数。</p>
      <ul className="ss-list" data-testid="lab-zhuli-orderflow-extras">
        <li><strong>「低位吸筹」组最差。</strong>H1 里公告前 60 日没涨的 1328 笔，比对照 +0.00%（t −2.07）；最贴近「主力悄悄吸筹」说法的那组，反而是最差的。</li>
        <li><strong>上龙虎榜但机构没买，明显跑输。</strong>8588 笔，比对照 −1.14%（不扣成本 −0.65%，t −8.95）。上榜本身就是负信号，机构买的那批只是没那么差。</li>
        <li><strong>H1 好的部分更像动量。</strong>公告前 60 日已经涨过的 2876 笔，比对照 +0.92%（t +2.15）。这更像「强的继续强」，不是吸筹。</li>
      </ul>

      <h3 className="ss-h3">追加：户数开始增加 5% 时卖出</h3>
      <p className="ss-p">
        用户 2026-12-08 提议：买入条件不变（户数降 ≥ 10% 且连降 2 期），不固定拿 60 天，而是等之后某次公告户数比上期增加 ≥ 5%，下一个交易日开盘卖。持有期间再出信号不加仓。样本 2013-04 至 2023-09，到截止还没卖的按收盘估值。「影子组合」是每笔同一时间段改拿同市值、同近期涨幅的一篮子股票。
      </p>
      <TableWrap label="户数增加 5% 卖出的回测" className="lab-wrap">
        <table className="cs-table lab-table" data-testid="lab-zhuli-orderflow-exit">
          <thead>
            <tr>
              <th scope="col" className="lab-sticky">区</th>
              <th scope="col" className="num">笔数</th>
              <th scope="col" className="num">持有中位数</th>
              <th scope="col" className="num">每笔比同类（扣成本）</th>
              <th scope="col" className="num">组合年化 / 回撤</th>
              <th scope="col" className="num">影子组合</th>
              <th scope="col" className="num">等权全部股票</th>
              <th scope="col" className="num">组合比影子每年</th>
            </tr>
          </thead>
          <tbody>
            <tr><th scope="row" className="lab-sticky">探索（70% 股票）</th><td className="num">3349</td><td className="num">109 日</td><td className="num">+1.40%（t +1.24）</td><td className="num">+13.7% / −58.7%</td><td className="num">+9.4% / −61.9%</td><td className="num">+8.1% / −65.0%</td><td className="num"><strong>+3.6%（t +1.77）</strong></td></tr>
            <tr><th scope="row" className="lab-sticky">验证（30% 股票）</th><td className="num">1432</td><td className="num">111 日</td><td className="num">+1.96%（t +1.22）</td><td className="num">+11.9% / −55.3%</td><td className="num">+10.1% / −61.9%</td><td className="num">+7.3% / −66.2%</td><td className="num"><strong>+1.4%（t +0.81）</strong></td></tr>
          </tbody>
        </table>
      </TableWrap>
      <ul className="ss-list">
        <li><strong>方向是正的，但不显著。</strong>每笔比同类多赚 1.4%–2.0%，可只有 42%–43% 的笔数跑赢，中位数是负的（靠少数大赚的拉高平均）；验证区组合只比影子多 1.4%/年。</li>
        <li><strong>「户数增加就卖」这个卖点没有择时作用。</strong>卖出门槛换成「只要增加」「增加 3%」「增加 10%」或加一年上限，组合年化都在 13.6%–13.8%。收益来自「户数降了以后拿几个月」，不是卖在了好时候。</li>
        <li><strong>回撤没有变小。</strong>它始终满仓拿着两百只左右的股票，回撤和大盘一样深（−55% 到 −59%）。</li>
        <li>这是用户要求的探索，属于 90 天规则的例外；不改上面 H1 的判定，也不进综合策略。</li>
      </ul>

      <h3 className="ss-h3">还没做</h3>
      <ul className="ss-list">
        <li>聪明钱（开源证券的分钟级量价定义，月频）与尾盘拉抬，都是只报告项。要等 5 分钟线下完再补，约 2026-12-09，样本只有 2020-01 至 2023-09。补在结果后面，不改上面的判定。</li>
      </ul>

      <h3 className="ss-h3">处理</h3>
      <ul className="ss-list">
        <li>不通过：不写预注册，不占锁箱预算，没有读过锁箱（2023-11 以后）的任何收益；综合策略与仓位规则不变。</li>
        <li>2027-03-08 前不试 H1–H3 的变体。「上榜且机构未买，回避」是在报告项里看到的，要检验须另写预注册，用锁箱或前推数据。</li>
        <li>历史统计，不构成买卖建议。</li>
      </ul>
      <p className="ss-p lab-rule">登记簿 L-143 · 计划、文献、三方讨论与结果在 docs/research/zhuli-orderflow-2026-12-08/。</p>
    </article>
  )
}

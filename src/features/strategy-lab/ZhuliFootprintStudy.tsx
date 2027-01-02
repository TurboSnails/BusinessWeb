import React from 'react'
import { TableWrap } from '../../components/ui'

/** L-144 R17「看得见成本和锁定期的主力」。数字照抄 docs/research/zhuli-footprint-2026-12-08/RESULTS.md */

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
  { name: 'H1 基金扎堆去冷门公司实地调研', hold: '20 日', zone: '探索', n: '428', mean: '+0.98%', ctrl: '+0.65%', exNet: '+0.33%', t: '−0.08', verdict: '第 1 关不过（t ≈ 0）' },
  { name: '', hold: '', zone: '验证', n: '190', mean: '+1.76%', ctrl: '+0.60%', exNet: '+1.16%', t: '+0.68' },
  { name: 'H2 定增破发、临近解禁', hold: '55 日', zone: '探索', n: '430', mean: '+1.29%', ctrl: '+2.30%', exNet: '−1.01%', t: '−1.32', verdict: '第 1 关不过（为负）' },
  { name: '', hold: '', zone: '验证', n: '160', mean: '+1.80%', ctrl: '+2.47%', exNet: '−0.67%', t: '−0.52' },
  { name: 'H3 员工持股在二级市场买完、股价贴近成本', hold: '60 日', zone: '探索', n: '204', mean: '+2.01%', ctrl: '+1.94%', exNet: '+0.07%', t: '+0.11', verdict: '无法判定（笔数不到 300，冻结前已知）' },
  { name: '', hold: '', zone: '验证', n: '77', mean: '+1.04%', ctrl: '−1.67%', exNet: '+2.70%', t: '+3.33' },
]

export default function ZhuliFootprintStudy(): JSX.Element {
  return (
    <article className="ss-section lab-study" id="lab-zhuli-footprint" aria-labelledby="lab-zhuli-footprint-title" data-testid="lab-zhuli-footprint">
      <p className="lab-status">2026-12-08 · 已完成 · L-144 · H1、H2 不通过 · H3 无法判定</p>
      <h2 id="lab-zhuli-footprint-title">看得见成本和锁定期的主力：跟着机构调研、定增、员工持股买，能不能吃到肉？</h2>
      <div className="ss-cover lab-answer" data-testid="lab-zhuli-footprint-answer">
        <p className="ss-cover__kicker">一句话</p>
        <p className="ss-cover__summary">
          <strong>H1、H2 不通过，H3 无法判定。</strong> 基金冷门调研扣成本后比同类多 0.33 个百分点（t −0.08），未过门槛；定增破发临近解禁时买入，比同类少赚 1.01%。员工持股买完且股价贴近成本的探索区只有 204 笔，低于事先设定的 300 笔门槛。定增股在解禁前两三个月的整体读数（−3.55%，t −5.62）只作报告。
        </p>
      </div>
      <p className="ss-p">
        接上一轮（主力痕迹，L-143）：盘口里看不清主力，但有几类主体的动作、成本价、锁定期是公开披露、带公告日的，散户第二天开盘就能跟。我们先查文献，再请三位立场不同的 agent（事件驱动交易员、怀疑派量化、公司治理与监管）各讨论两轮，逐项取两票以上的写法，规则在看任何收益之前冻结并推送。
      </p>

      <h3 className="ss-h3">三条假设：判定</h3>
      <p className="ss-p">
        读法同上一轮：「对照」是同一天、同市值档、同近 20 日涨幅档的全部合格股票同样持有的平均收益；「比对照」是照信号买、扣掉佣金印花税和滑点后比对照多赚多少。探索区是 2023-10 以前、按代码哈希取的 70% 股票；验证区是另外 30%，只跑一次。
      </p>
      <TableWrap label="三条假设的判定" className="lab-wrap">
        <table className="cs-table lab-table" data-testid="lab-zhuli-footprint-verdicts">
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
        <li><strong>H1 机构调研：</strong>1260 个事件里只有 437 笔能进股票池，冷门公司多是小市值，被「剔除最小 30%」挡在外面。按笔平均 +0.33%，可只有 41% 跑赢对照，按日期平均后 t −0.08；晚一天买就变成 −0.33%。文献里调研的超额集中在低成交量的被忽视小公司，能成交、能跟的股票里看不到。</li>
        <li><strong>H2 定增：</strong>58% 的笔数跑输对照，大、中、小市值档都为负。2017-02 再融资新规之前 +1.41%、之后 −1.81%，方向相反：新规后定价改成市场化询价，「把股价维护到解禁」的老套路不再出现。这是事后分段看到的，不能回头只做 2017 年以前。</li>
        <li><strong>H3 员工持股：</strong>探索区 204 笔，扣费后比对照多 0.07 个百分点。验证区 77 笔、比对照多 2.70 个百分点，只作报告。</li>
        <li><strong>独立复算</strong>在容差内复现了 H1（+0.42%、t −0.02）和 H2（−1.02%、t −1.34）。H3 的复算结果为 −0.81%，与主结果的差异来自 12 笔边界交易（市值剔除线上的 6 笔、顺延 20 天仍卖不出的 6 笔），仍为无法判定。</li>
      </ul>

      <h3 className="ss-h3">报告项里最有信息量的</h3>
      <p className="ss-p">这些只报告、不参与判定，也不用来挑参数。</p>
      <ul className="ss-list" data-testid="lab-zhuli-footprint-extras">
        <li><strong>临近解禁的定增股整体跑输。</strong>不设破发条件，所有定增在解禁前第 60 天买、拿到解禁前 5 天：1453 笔比同类少 3.55%（t −5.62）。破得越深反而越不差（跌破 1.00 / 0.95 / 0.90 倍发行价：−1.41% / −1.01% / −0.52%）：护盘也许有，但抵不过解禁前的抛压。可以作为「解禁前回避」的新假设，要另写预注册、用锁箱或前推数据检验。</li>
        <li><strong>草案公告第二天买，吃不到肉。</strong>员工持股草案 846 笔 −0.18%，股权激励草案 1832 笔 +0.01%。文献里公告当天的涨幅，散户第二天开盘已经拿不到了。</li>
        <li><strong>数据上的坑。</strong>机构调研有两路数据，一路来自年报，公告晚 4 到 14 个月，散户当时看不到，只能用互动易那一路（2014 年起才齐全）。员工持股的购买均价要从公告正文里抠，人工核对 100 条，三项全对 95 条。</li>
      </ul>

      <h3 className="ss-h3">处理</h3>
      <ul className="ss-list">
        <li>H1、H2 不通过，H3 无法判定：不写预注册，不占锁箱预算，没有读过锁箱（2023-11 以后）的任何收益；综合策略与仓位规则不变。</li>
        <li>2027-03-08 前不试这三条的变体。</li>
        <li>历史统计，不构成买卖建议。</li>
      </ul>
      <p className="ss-p lab-rule">登记簿 L-144 · 计划、文献、数据说明、三方讨论与结果在 docs/research/zhuli-footprint-2026-12-08/。</p>
    </article>
  )
}
